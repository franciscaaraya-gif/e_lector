
'use client';
export const dynamic = 'force-dynamic';

import { Suspense, useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { collection, doc, getDoc, getDocs, query, where, runTransaction, limit, Timestamp } from 'firebase/firestore';
import { signInAnonymously } from 'firebase/auth';

import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import Link from 'next/link';
import { ElectorIcon } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { AlertCircle, ArrowLeft, Loader2 } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth, useFirestore, useUser } from '@/firebase';
import { Poll, PollLookup, VoterStatus } from '@/lib/types';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Form, FormControl, FormField, FormItem, FormMessage } from '@/components/ui/form';
import { useToast } from '@/hooks/use-toast';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { cn, exclusiveOptionKind } from '@/lib/utils';
import { verifyPersonalToken, readStoredLink, isLinkRequiredForGroup, hashToken, linkDocId } from '@/lib/personal-link';

function VotePageClient() {
    const { pollId } = useParams() as { pollId: string };
    const searchParams = useSearchParams();
    const router = useRouter();
    const { toast } = useToast();
    const voterId = searchParams.get('voterId');
    const tokenParam = searchParams.get('t');

    const [poll, setPoll] = useState<Poll | null>(null);
    const [voterDocId, setVoterDocId] = useState<string | null>(null);
    const [adminId, setAdminId] = useState<string | null>(null);
    // Si la votación exige enlace personal: grupo y código verificados al abrir (se vuelven a comprobar al enviar)
    const [linkCheck, setLinkCheck] = useState<{ groupId: string; token: string } | null>(null);
    const [error, setError] = useState<string>('');
    const [isFetchingData, setIsFetchingData] = useState(true);

    const firestore = useFirestore();
    const auth = useAuth();
    const { user, isUserLoading: isAuthLoading } = useUser();

    useEffect(() => {
        if (!auth || isAuthLoading || user) return;

        signInAnonymously(auth).catch(err => {
            setError("Se requiere autenticación para votar.");
        });
    }, [auth, user, isAuthLoading]);

    useEffect(() => {
        if (!voterId) {
            setError("Falta el Número de Registro.");
            setIsFetchingData(false);
            return;
        }

        if (!firestore || !pollId || isAuthLoading || !user) {
            return;
        }

        const fetchPollData = async () => {
            setIsFetchingData(true);
            setError('');
            try {
                const lookupSnap = await getDoc(doc(firestore, 'poll-lookup', pollId));
                if (!lookupSnap.exists()) throw new Error('Votación no encontrada o inválida.');
                const adminId = (lookupSnap.data() as PollLookup).adminId;
                setAdminId(adminId);

                const pollSnap = await getDoc(doc(firestore, 'admins', adminId, 'polls', pollId));
                if (!pollSnap.exists()) throw new Error('Votación no encontrada o inválida.');
                
                const pollData = { id: pollSnap.id, ...pollSnap.data() } as Poll;
                if (pollData.status !== 'active') throw new Error('Esta votación no se encuentra activa en este momento.');
                
                // Enlace personal: si el grupo de la votación lo exige, sin él (o con uno ajeno) no se puede votar
                const groupId = pollData.groupId;
                if (groupId && await isLinkRequiredForGroup(firestore, adminId, groupId)) {
                    let t = tokenParam;
                    if (!t) {
                        const stored = readStoredLink(adminId, groupId);
                        if (stored && stored.voterId === voterId) t = stored.token;
                    }
                    const linkOk = await verifyPersonalToken(firestore, adminId, groupId, voterId!, t);
                    if (!linkOk) throw new Error('Esta votación exige tu enlace personal. Retíralo en la bandeja de entrada o avisa al secretario.');
                    setLinkCheck({ groupId, token: t! });
                }

                setPoll(pollData);

                const votersRef = collection(firestore, 'admins', adminId, 'polls', pollId, 'voters');
                const q = query(votersRef, where('voterId', '==', voterId), limit(1));
                const voterSnap = await getDocs(q);

                if (voterSnap.empty) throw new Error('No eres elegible para votar en esta votación, o tu Número de Registro es incorrecto.');

                const voterDoc = voterSnap.docs[0];
                const voterStatusData = voterDoc.data() as VoterStatus;

                if (voterStatusData.hasVoted) throw new Error('Ya has emitido tu voto para esta votación.');
                
                if (voterStatusData.enabled === false) {
                    throw new Error('No tienes permitido votar en esta votación.');
                }

                setVoterDocId(voterDoc.id);

            } catch (err: any) {
                setError(err.message);
            } finally {
                setIsFetchingData(false);
            }
        };

        fetchPollData();
    }, [firestore, user, isAuthLoading, pollId, voterId, tokenParam]);

    const formSchema = z.object({
        selectedOptions: poll?.pollType === 'simple'
            ? z.string({ required_error: "Debes seleccionar una opción.", invalid_type_error: "Debes seleccionar una opción." })
            : z.array(z.string()).min(1, "Debes seleccionar al menos una opción.").max(poll?.maxSelections || poll?.options.length || 0, `Puedes seleccionar como máximo ${poll?.maxSelections} opciones.`)
    });

    const form = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            selectedOptions: poll?.pollType === 'simple' ? undefined : [],
        },
    });

    const { formState: { isSubmitting } } = form;

    // useForm toma defaultValues solo en el primer render, cuando `poll` aún es null,
    // y en votaciones simples el valor inicial quedaba como [] en vez de vacío.
    // Al cargar la votación se reinicia con el valor inicial correcto.
    useEffect(() => {
        if (!poll) return;
        form.reset({ selectedOptions: poll.pollType === 'simple' ? undefined : [] });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [poll?.id, poll?.pollType]);

    async function onSubmit(values: z.infer<typeof formSchema>) {
        if (!firestore || !poll || !adminId || !voterDocId) {
            toast({ variant: 'destructive', title: 'Error', description: 'No se pudo enviar el voto. Faltan datos.' });
            return;
        }

        // Defensa: «Blanco»/«Nulo» no pueden ir junto a otras opciones
        const chosen = Array.isArray(values.selectedOptions) ? values.selectedOptions : [values.selectedOptions];
        const hasExclusive = poll.options.some(o => chosen.includes(String(o.id)) && exclusiveOptionKind(o.text));
        if (hasExclusive && chosen.length > 1) {
            toast({ variant: 'destructive', title: 'Selección no válida', description: '«Blanco» y «Nulo» no se pueden combinar con otras opciones.' });
            return;
        }

        try {
            // Shuffling: Redondeo de tiempo a bloques de 10 segundos para romper correlación temporal
            const now = Date.now();
            const rounded = Math.floor(now / 10000) * 10000;
            // Aseguramos que el voto no sea anterior a la activación de la encuesta para cumplir reglas de seguridad
            const activatedMillis = poll.activatedAt?.toMillis() || now;
            const createdAtMillis = Math.max(rounded, activatedMillis);
            const createdAt = Timestamp.fromMillis(createdAtMillis);

            const votesRef = collection(firestore, 'admins', adminId, 'polls', pollId, 'votes');
            const newVoteRef = doc(votesRef); // ID automático generado por Firebase
            const voterRef = doc(firestore, 'admins', adminId, 'polls', pollId, 'voters', voterDocId);

            // Transacción: se lee el registro del votante y solo si NO ha votado se
            // crea el voto y se marca hasVoted. Si dos envíos llegan a la vez (doble toque,
            // dos pestañas), Firestore reintenta el segundo y este ve hasVoted = true.
            // Si se exige enlace personal, se vuelve a comprobar AHORA que sigue vigente (por si lo liberaron
            // mientras esta pantalla estaba abierta).
            const expectedHash = linkCheck ? await hashToken(linkCheck.token) : null;
            const linkRef = linkCheck ? doc(firestore, 'admins', adminId, 'voterLinks', linkDocId(linkCheck.groupId, voterId!)) : null;

            await runTransaction(firestore, async (tx) => {
                if (linkRef && expectedHash) {
                    const linkSnap = await tx.get(linkRef);
                    if (!linkSnap.exists() || linkSnap.data()?.tokenHash !== expectedHash) {
                        throw new Error('Tu enlace personal ya no es válido. Retira uno nuevo o avisa al secretario.');
                    }
                }
                const voterSnap = await tx.get(voterRef);
                if (!voterSnap.exists()) throw new Error('No se encontró tu registro en esta votación.');
                const v = voterSnap.data() as VoterStatus;
                if (v.hasVoted) throw new Error('Ya has emitido tu voto para esta votación.');
                if (v.enabled === false) throw new Error('No tienes permitido votar en esta votación.');

                tx.set(newVoteRef, {
                    pollId: poll.id,
                    adminId: adminId,
                    selectedOptions: Array.isArray(values.selectedOptions) ? values.selectedOptions : [values.selectedOptions],
                    createdAt: createdAt,
                });
                tx.update(voterRef, { hasVoted: true });
            });

            router.push(`/vote/success?voterId=${encodeURIComponent(voterId!)}&salaId=${adminId}${tokenParam ? `&t=${tokenParam}` : ''}${poll.groupId ? `&g=${poll.groupId}` : ''}`);

        } catch (err: any) {
            toast({ variant: 'destructive', title: 'Error al emitir el voto', description: err.message });
        }
    }
    
    const headerContent = (
        <div className="flex justify-center mb-8">
            <div className="flex items-center justify-center gap-2">
                <ElectorIcon className="h-10 w-10 text-primary" />
                <span className="text-2xl font-bold tracking-tight text-primary font-headline">E-lector</span>
            </div>
        </div>
    );
    
    const pageLayout = (content: React.ReactNode) => (
        <div className="flex min-h-dvh flex-col items-center justify-center bg-background p-4">
            <div className="w-full max-w-2xl">
                {headerContent}
                {content}
            </div>
        </div>
    );
    
    if (!voterId) {
        return pageLayout(
             <Card>
                <CardHeader>
                    <CardTitle>Falta el Número de Registro</CardTitle>
                </CardHeader>
                <CardContent>
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertTitle>Parámetro no encontrado</AlertTitle>
                        <AlertDescription>
                            Para votar, tu Número de Registro debe estar incluido en el enlace. Por favor, accede a través de tu bandeja de entrada.
                        </AlertDescription>
                    </Alert>
                </CardContent>
                <CardFooter>
                   <Button asChild variant="outline" className='w-full'>
                        <Link href="/inbox">
                            <ArrowLeft className="mr-2 h-4 w-4" />
                            Ir a la Bandeja de Entrada
                        </Link>
                    </Button>
                </CardFooter>
            </Card>
        );
    }

    if (isAuthLoading || isFetchingData) {
        return pageLayout(<LoadingSkeleton />);
    }
    
    if (error) {
        return pageLayout(
            <Card>
                <CardHeader>
                    <CardTitle>No se puede votar</CardTitle>
                    <CardDescription>
                        Ha ocurrido un problema al intentar cargar la votación.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertTitle>Error</AlertTitle>
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                </CardContent>
                <CardFooter>
                   <Button asChild variant="outline" className='w-full'>
                        <Link href="/inbox">
                            <ArrowLeft className="mr-2 h-4 w-4" />
                            Volver a la bandeja de entrada
                        </Link>
                    </Button>
                </CardFooter>
            </Card>
        );
    }
    
    if (!poll) {
        return pageLayout(<LoadingSkeleton />);
    }

    return pageLayout(
        <Card className="shadow-lg border-2">
            <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)}>
                    <CardHeader className="text-center space-y-2">
                        <CardTitle className="text-3xl font-headline text-primary">{poll.question}</CardTitle>
                        <CardDescription className="text-base">
                            {poll.pollType === 'simple'
                                ? 'Selecciona una única opción de la lista.'
                                : `Puedes seleccionar hasta ${poll.maxSelections} opciones de la lista. «Blanco» y «Nulo» no se pueden combinar con otras opciones.`}
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="px-6">
                        <FormField
                            control={form.control}
                            name="selectedOptions"
                            render={({ field }) => (
                                <FormItem>
                                    <FormControl>
                                        {poll.pollType === 'simple' ? (
                                            <RadioGroup 
                                                onValueChange={field.onChange} 
                                                value={field.value as string}
                                                className="space-y-3"
                                            >
                                                {poll.options.map((option) => {
                                                    const isSelected = field.value === String(option.id);
                                                    // IMPORTANTE: el cambio de opción lo hace SOLO el control de Radix
                                                    // (vía onValueChange). No agregar onClick a la tarjeta: Radix emite
                                                    // un clic extra desde un <input> oculto y provoca un bucle que
                                                    // impide cambiar de opción. El <label> ocupa toda la tarjeta.
                                                    return (
                                                        <FormItem key={option.id} className="space-y-0">
                                                            <Label
                                                                className={cn(
                                                                    "flex items-center space-x-3 rounded-lg border-2 p-4 transition-all cursor-pointer font-bold text-lg leading-normal",
                                                                    isSelected
                                                                        ? "bg-primary text-primary-foreground border-primary shadow-md"
                                                                        : "bg-background border-input hover:border-primary/30"
                                                                )}
                                                            >
                                                                <FormControl>
                                                                    <RadioGroupItem
                                                                        value={String(option.id)}
                                                                        className="sr-only"
                                                                    />
                                                                </FormControl>
                                                                <span className="flex-1 py-2">{option.text}</span>
                                                            </Label>
                                                        </FormItem>
                                                    );
                                                })}
                                            </RadioGroup>
                                        ) : (
                                            <div className="space-y-3">
                                                {poll.options.map((option) => {
                                                    const currentValues = (field.value || []) as string[];
                                                    const isSelected = currentValues.includes(String(option.id));
                                                    
                                                    const handleToggle = () => {
                                                        // «Blanco» y «Nulo» son excluyentes: al elegir uno se quitan las demás opciones,
                                                        // y al elegir cualquier otra opción se quitan «Blanco» y «Nulo».
                                                        const exclusiveIds = poll.options
                                                            .filter(o => exclusiveOptionKind(o.text))
                                                            .map(o => String(o.id));
                                                        const thisIsExclusive = !!exclusiveOptionKind(option.text);
                                                        let next: string[];
                                                        if (isSelected) {
                                                            next = currentValues.filter(v => v !== String(option.id));
                                                        } else if (thisIsExclusive) {
                                                            next = [String(option.id)];
                                                        } else {
                                                            next = [...currentValues.filter(v => !exclusiveIds.includes(v)), String(option.id)];
                                                        }
                                                        
                                                        if (!isSelected && poll.maxSelections && next.length > poll.maxSelections) {
                                                            toast({
                                                                title: 'Máximo de opciones alcanzado',
                                                                description: `Puedes elegir hasta ${poll.maxSelections}. Quita una para elegir otra.`,
                                                            });
                                                            return;
                                                        }
                                                        field.onChange(next);
                                                    };

                                                    // Igual que en la selección única: el cambio lo hace SOLO el control
                                                    // (onCheckedChange). No agregar onClick a la tarjeta (ver nota arriba).
                                                    return (
                                                        <FormItem key={option.id} className="space-y-0">
                                                            <Label
                                                                className={cn(
                                                                    "flex items-center space-x-3 rounded-lg border-2 p-4 transition-all cursor-pointer font-bold text-lg leading-normal",
                                                                    isSelected
                                                                        ? "bg-primary text-primary-foreground border-primary shadow-md"
                                                                        : "bg-background border-input hover:border-primary/30"
                                                                )}
                                                            >
                                                                <FormControl>
                                                                    <Checkbox
                                                                        className="sr-only"
                                                                        checked={isSelected}
                                                                        onCheckedChange={handleToggle}
                                                                    />
                                                                </FormControl>
                                                                <span className="flex-1 py-2">{option.text}</span>
                                                            </Label>
                                                        </FormItem>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </FormControl>
                                    <FormMessage className="pt-4 text-center text-base" />
                                </FormItem>
                            )}
                        />
                    </CardContent>
                    <CardFooter className="pt-4 px-6 pb-8">
                        <Button type="submit" disabled={isSubmitting} className="w-full h-14 text-xl font-bold rounded-xl shadow-md">
                            {isSubmitting && <Loader2 className="mr-2 h-6 w-6 animate-spin" />}
                            Confirmar y Enviar Voto
                        </Button>
                    </CardFooter>
                </form>
            </Form>
        </Card>
    );
}

function LoadingSkeleton() {
    return (
        <Card>
            <CardHeader>
                <Skeleton className="h-8 w-3/4" />
                <Skeleton className="h-4 w-1/2 mt-2" />
            </CardHeader>
            <CardContent className="space-y-3">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
            </CardContent>
             <CardFooter>
                <Skeleton className="h-10 w-full" />
            </CardFooter>
        </Card>
    );
}

export default function VotePage() {
  return (
    <Suspense fallback={<LoadingSkeleton />}>
      <VotePageClient />
    </Suspense>
  );
}
