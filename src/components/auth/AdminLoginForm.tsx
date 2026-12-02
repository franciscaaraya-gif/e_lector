'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { signInWithEmailAndPassword, signInWithPopup, OAuthProvider, signOut, setPersistence, browserLocalPersistence } from 'firebase/auth';
import { doc, getDoc, collection, query, where, getDocs, setDoc } from 'firebase/firestore'; 
import { useAuth, useFirestore } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Loader2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Separator } from '../ui/separator';

const formSchema = z.object({
  email: z.string().email({ message: 'Por favor, introduce un correo electrónico válido.' }),
  password: z.string().min(1, { message: 'La contraseña no puede estar vacía.' }),
});

function MicrosoftIcon(props: React.SVGProps<SVGSVGElement>) {
    return (
      <svg viewBox="0 0 21 21" xmlns="http://www.w3.org/2000/svg" {...props}>
        <path fill="#f25022" d="M1 1h9v9H1z" />
        <path fill="#00a4ef" d="M1 11h9v9H1z" />
        <path fill="#7fba00" d="M11 1h9v9h-9z" />
        <path fill="#ffb900" d="M11 11h9v9h-9z" />
      </svg>
    );
}

export function AdminLoginForm() {
  const auth = useAuth();
  const firestore = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  const [isMicrosoftLoading, setIsMicrosoftLoading] = useState(false);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const onSubmit = async (values: z.infer<typeof formSchema>) => {
    if (!auth) {
        toast({
            variant: 'destructive',
            title: 'Error de Firebase',
            description: 'La autenticación no está disponible. Por favor, recarga la página.',
        });
        return;
    }
    
    setIsLoading(true);
    try {
      // Usar browserLocalPersistence para que el admin no pierda sesión al refrescar
      await setPersistence(auth, browserLocalPersistence);
      const cred = await signInWithEmailAndPassword(auth, values.email, values.password);
      // Perfil mínimo para poder ser colaborador; la sala propia solo se habilita desde authorizedAdmins
      if (firestore && cred.user.email) {
        const adminRef = doc(firestore, 'admins', cred.user.uid);
        const adminSnap = await getDoc(adminRef);
        if (!adminSnap.exists()) {
          await setDoc(adminRef, { id: cred.user.uid, email: cred.user.email.toLowerCase(), isBombero: false });
        }
      }
    } catch (error: any) {
      let description = 'Ocurrió un error inesperado.';
      if (error.code === 'auth/user-not-found' || error.code === 'auth/wrong-password' || error.code === 'auth/invalid-credential') {
        description = 'El correo electrónico o la contraseña son incorrectos.';
      }
      toast({
        variant: 'destructive',
        title: 'Error al iniciar sesión',
        description,
      });
    } finally {
      setIsLoading(false);
    }
  };
  
  const handleMicrosoftSignIn = async () => {
    if (!auth || !firestore) {
      toast({
        variant: "destructive",
        title: "Error de configuración",
        description: "Los servicios de autenticación no están listos.",
      });
      return;
    }

    setIsMicrosoftLoading(true);
    try {
      await setPersistence(auth, browserLocalPersistence);
      const provider = new OAuthProvider('microsoft.com');
      const result = await signInWithPopup(auth, provider);
      const user = result.user;

      if (!user.email) {
          await signOut(auth);
          toast({
            variant: 'destructive',
            title: 'Error de Cuenta',
            description: 'Tu cuenta de Microsoft no tiene un correo electrónico asociado.'
          });
          setIsMicrosoftLoading(false);
          return;
      }
      
      const userEmail = user.email.toLowerCase();
      const authQuery = query(collection(firestore, "authorizedAdmins"), where("email", "==", userEmail));
      const authQuerySnapshot = await getDocs(authQuery);

      // Entra cualquier cuenta de Microsoft. Solo las de la lista de autorizados tienen sala propia
      // habilitada (isBombero); las demás ven un aviso, y pueden ser colaboradoras de otra sala.
      const autorizado = !authQuerySnapshot.empty;
      const adminDocRef = doc(firestore, 'admins', user.uid);
      const adminDocSnap = await getDoc(adminDocRef);

      if (!adminDocSnap.exists()) {
          await setDoc(adminDocRef, {
              id: user.uid,
              email: userEmail,
              isBombero: autorizado,
          });
      } else if (autorizado && adminDocSnap.data()?.isBombero !== true) {
          await setDoc(adminDocRef, { isBombero: true }, { merge: true });
      }
    } catch (error: any) {
        let title = 'Error de autenticación';
        let description = 'Ocurrió un error inesperado.';
        
        if (error.code === 'auth/popup-closed-by-user') {
            description = 'Has cerrado la ventana de inicio de sesión.';
        }

        toast({
            variant: 'destructive',
            title: title,
            description,
        });
    } finally {
      setIsMicrosoftLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-2xl font-headline">Acceso de Administrador</CardTitle>
        <CardDescription>Introduce tu correo y contraseña para continuar.</CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Correo Electrónico</FormLabel>
                  <FormControl>
                    <Input placeholder="admin@ejemplo.com" {...field} disabled={isLoading || isMicrosoftLoading} type="email" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Contraseña</FormLabel>
                  <FormControl>
                    <Input placeholder="••••••••" {...field} disabled={isLoading || isMicrosoftLoading} type="password" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" disabled={isLoading || isMicrosoftLoading} className="w-full">
                {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Iniciar sesión
            </Button>
          </form>
        </Form>
        <div className="relative my-6">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-background px-2 text-muted-foreground">O</span>
          </div>
        </div>
        <Button variant="outline" className="w-full" onClick={handleMicrosoftSignIn} disabled={isLoading || isMicrosoftLoading}>
            {isMicrosoftLoading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
                <MicrosoftIcon className="mr-2 h-4 w-4" />
            )}
            Continuar con Microsoft
        </Button>
      </CardContent>
    </Card>
  );
}