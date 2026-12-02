'use client';

import { useMemo, useState } from 'react';
import { collection, doc, deleteDoc, setDoc, serverTimestamp, query, where } from 'firebase/firestore';
import { format } from 'date-fns';
import { Copy, KeyRound, Loader2, MessageCircle, RotateCcw } from 'lucide-react';

import { useFirestore, useCollection, useDoc, useMemoFirebase } from '@/firebase';
import { useSalaUser } from '@/components/admin/SalaProvider';
import { VoterGroup, VoterLink } from '@/lib/types';
import { linkDocId, generateToken, hashToken } from '@/lib/personal-link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';

type Member = { id: string; nombre: string; apellido: string };
type EnlaceGrupo = { requiere?: boolean };

/**
 * Enlaces personales de UN grupo: interruptor "exigir enlace", enlace/QR de retiro para el grupo,
 * estado de cada integrante y botones para generar o liberar el enlace de una persona.
 */
export function GroupLinksCard({ groupId, group }: { groupId: string; group: VoterGroup }) {
  const firestore = useFirestore();
  const { user } = useSalaUser();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toGenerate, setToGenerate] = useState<{ member: Member; hasLink: boolean } | null>(null);
  const [toRelease, setToRelease] = useState<Member | null>(null);
  const [generated, setGenerated] = useState<{ name: string; url: string } | null>(null);

  const configRef = useMemoFirebase(() => {
    if (!firestore || !user) return null;
    return doc(firestore, 'admins', user.uid, 'enlaceGrupos', groupId);
  }, [firestore, user, groupId]);
  const { data: config } = useDoc<EnlaceGrupo>(configRef);
  const requiere = config?.requiere === true;

  const linksQuery = useMemoFirebase(() => {
    if (!firestore || !user) return null;
    return query(collection(firestore, 'admins', user.uid, 'voterLinks'), where('groupId', '==', groupId));
  }, [firestore, user, groupId]);
  const { data: links } = useCollection<VoterLink>(linksQuery);

  const members: Member[] = useMemo(
    () => (group.voters || []).map(v => ({ id: v.id, nombre: v.nombre, apellido: v.apellido })),
    [group.voters]
  );
  const byDoc = useMemo(() => new Map<string, VoterLink>((links || []).map((l): [string, VoterLink] => [l.id, l])), [links]);
  const retirados = members.filter(m => byDoc.has(linkDocId(groupId, m.id))).length;

  const retiroUrl = typeof window !== 'undefined' && user
    ? `${window.location.origin}/inbox?salaId=${encodeURIComponent(user.uid)}&grupoId=${encodeURIComponent(groupId)}`
    : '';

  const toggleRequiere = async (value: boolean) => {
    if (!configRef) return;
    setSaving(true);
    try {
      await setDoc(configRef, { requiere: value }, { merge: true });
      toast({ title: value ? 'Enlace personal exigido en este grupo' : 'Enlace personal desactivado en este grupo' });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'No se pudo guardar el cambio', description: `${err?.code || 'error'}`.slice(0, 120) });
    } finally { setSaving(false); }
  };

  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); toast({ title: 'Copiado' }); }
    catch { toast({ variant: 'destructive', title: 'No se pudo copiar' }); }
  };

  // El enlace se muestra UNA vez: en la base solo queda la huella.
  const generate = async () => {
    if (!firestore || !user || !toGenerate) return;
    const m = toGenerate.member;
    setBusy(true);
    try {
      const token = generateToken();
      const tokenHash = await hashToken(token);
      await setDoc(doc(firestore, 'admins', user.uid, 'voterLinks', linkDocId(groupId, m.id)), {
        adminId: user.uid,
        groupId,
        voterId: m.id,
        tokenHash,
        retiradoAt: serverTimestamp(),
      });
      const url = `${window.location.origin}/inbox/polls?salaId=${encodeURIComponent(user.uid)}&voterId=${encodeURIComponent(m.id)}&g=${encodeURIComponent(groupId)}&t=${token}`;
      setGenerated({ name: `${m.nombre} ${m.apellido}`.trim(), url });
      setToGenerate(null);
    } catch {
      toast({ variant: 'destructive', title: 'No se pudo generar el enlace' });
    } finally { setBusy(false); }
  };

  const release = async () => {
    if (!firestore || !user || !toRelease) return;
    setBusy(true);
    try {
      await deleteDoc(doc(firestore, 'admins', user.uid, 'voterLinks', linkDocId(groupId, toRelease.id)));
      toast({ title: 'Enlace liberado', description: 'El enlace anterior ya no sirve; la persona puede retirar uno nuevo.' });
      setToRelease(null);
    } catch {
      toast({ variant: 'destructive', title: 'No se pudo liberar el enlace' });
    } finally { setBusy(false); }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg flex items-center gap-2"><KeyRound className="h-5 w-5" /> Enlaces personales</CardTitle>
        <CardDescription>
          Cada integrante retira su enlace una sola vez, solo para este grupo. Al crear otro grupo, los enlaces son nuevos.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-center justify-between gap-4 rounded-md border p-3">
          <div className="space-y-1">
            <Label htmlFor="exigir-enlace" className="font-semibold">Exigir enlace personal para votar</Label>
            <p className="text-xs text-muted-foreground">
              Activado: en las votaciones de este grupo solo vota quien retiró su enlace. Desactivado: se vota con el N° de registro.
            </p>
          </div>
          <Switch id="exigir-enlace" checked={requiere} disabled={saving} onCheckedChange={toggleRequiere} />
        </div>

        <div className="space-y-2">
          <Label className="font-semibold">Enlace para que retiren el suyo</Label>
          <div className="flex flex-col sm:flex-row gap-3 items-start">
            <div className="flex-1 w-full space-y-2">
              <div className="text-xs font-mono break-all rounded-md bg-muted p-2">{retiroUrl}</div>
              <Button type="button" variant="outline" size="sm" onClick={() => copy(retiroUrl)}>
                <Copy className="h-3.5 w-3.5 mr-1" /> Copiar enlace
              </Button>
            </div>
            {retiroUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${encodeURIComponent(retiroUrl)}`}
                alt="QR para retirar el enlace de este grupo"
                width={140}
                height={140}
                className="rounded-md border"
              />
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-md border p-2"><div className="text-xl font-bold">{members.length}</div><div className="text-[10px] uppercase text-muted-foreground">En el grupo</div></div>
          <div className="rounded-md border p-2"><div className="text-xl font-bold text-green-600">{retirados}</div><div className="text-[10px] uppercase text-muted-foreground">Retiraron</div></div>
          <div className="rounded-md border p-2"><div className="text-xl font-bold text-orange-600">{members.length - retirados}</div><div className="text-[10px] uppercase text-muted-foreground">Sin retirar</div></div>
        </div>

        <div className="border rounded-md overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nombre</TableHead>
                <TableHead>Enlace</TableHead>
                <TableHead className="text-right"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map(m => {
                const link = byDoc.get(linkDocId(groupId, m.id));
                return (
                  <TableRow key={m.id}>
                    <TableCell className="font-medium">{`${m.apellido} ${m.nombre}`.trim()}</TableCell>
                    <TableCell>
                      {link ? (
                        <Badge className="bg-green-100 text-green-800 hover:bg-green-100">
                          Retiró{link.retiradoAt?.toDate ? ` · ${format(link.retiradoAt.toDate(), 'dd/MM HH:mm')}` : ''}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-orange-700 border-orange-300">Sin retirar</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant={link ? 'ghost' : 'default'} onClick={() => setToGenerate({ member: m, hasLink: !!link })}>
                          <KeyRound className="h-3.5 w-3.5 mr-1" /> Generar
                        </Button>
                        {link && (
                          <Button size="sm" variant="outline" onClick={() => setToRelease(m)}>
                            <RotateCcw className="h-3.5 w-3.5 mr-1" /> Liberar
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </CardContent>

      <AlertDialog open={!!toGenerate} onOpenChange={o => { if (!o) setToGenerate(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Generar el enlace de {toGenerate ? `${toGenerate.member.nombre} ${toGenerate.member.apellido}` : ''}?</AlertDialogTitle>
            <AlertDialogDescription>
              {toGenerate?.hasLink
                ? 'Esta persona ya retiró su enlace: el actual dejará de funcionar y solo servirá el nuevo.'
                : 'Quedará marcado como retirado y la persona ya no podrá retirarlo sola.'}
              {' '}El enlace se muestra una sola vez, así que envíaselo enseguida.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); generate(); }} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Generar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!toRelease} onOpenChange={o => { if (!o) setToRelease(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Liberar el enlace de {toRelease ? `${toRelease.nombre} ${toRelease.apellido}` : ''}?</AlertDialogTitle>
            <AlertDialogDescription>
              El enlace actual dejará de funcionar y la persona deberá retirar uno nuevo con su N° de registro. Hazlo solo después de confirmar quién es.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); release(); }} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Liberar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!generated} onOpenChange={o => { if (!o) setGenerated(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Enlace de {generated?.name}</DialogTitle>
            <DialogDescription>Envíaselo ahora: no se vuelve a mostrar. Si lo pierdes, usa «Generar» otra vez.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Button asChild className="w-full h-12 font-bold bg-green-600 hover:bg-green-700 text-white">
              <a href={`https://wa.me/?text=${encodeURIComponent(`Tu enlace personal para votar en E-lector (no lo compartas): ${generated?.url ?? ''}`)}`} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="mr-2 h-5 w-5" /> Enviar por WhatsApp
              </a>
            </Button>
            <Button type="button" variant="outline" className="w-full" onClick={() => generated && copy(generated.url)}>
              <Copy className="mr-2 h-4 w-4" /> Copiar enlace
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
