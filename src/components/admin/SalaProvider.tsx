'use client';

import { createContext, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import { collection, collectionGroup, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import { useFirestore, useUser } from '@/firebase';

/**
 * Sala (administrador dueño) sobre la que trabaja la sesión actual.
 * - Un administrador trabaja sobre su propia sala.
 * - Un colaborador (añadido en Configuración > Colaboradores) trabaja sobre la sala de quien lo añadió.
 */
type SalaState = { salaId: string | null; isLoading: boolean; isCollaborator: boolean; habilitada: boolean };

const SalaContext = createContext<SalaState | null>(null);

export function SalaProvider({ children }: { children: ReactNode }) {
  const { user, isUserLoading } = useUser();
  const firestore = useFirestore();
  const [state, setState] = useState<SalaState>({ salaId: null, isLoading: true, isCollaborator: false, habilitada: true });

  const uid = user && !user.isAnonymous ? user.uid : null;
  const email = user?.email ?? null;

  useEffect(() => {
    if (isUserLoading) return;
    if (!uid || !firestore) {
      setState({ salaId: null, isLoading: !!uid && !firestore, isCollaborator: false, habilitada: true });
      return;
    }
    let cancelled = false;
    setState(s => ({ ...s, isLoading: true }));
    (async () => {
      // 1) ¿Es colaborador de otra sala?
      let ownerId: string | null = null;
      try {
        const snap = await getDocs(query(collectionGroup(firestore, 'collaborators'), where('id', '==', uid), limit(1)));
        ownerId = snap.empty ? null : snap.docs[0].ref.parent.parent?.id ?? null;
      } catch { /* sin acceso: se sigue con la sala propia */ }
      if (ownerId && ownerId !== uid) {
        return { salaId: ownerId, isCollaborator: true, habilitada: true };
      }
      // 2) Sala propia: solo si está habilitada (lista authorizedAdmins, o perfil ya habilitado antes)
      let habilitada = false;
      try {
        const profile = await getDoc(doc(firestore, 'admins', uid));
        if (profile.exists() && profile.data()?.isBombero === true) habilitada = true;
        if (!habilitada && email) {
          const variants = Array.from(new Set([email.toLowerCase(), email]));
          const auth = await getDocs(query(collection(firestore, 'authorizedAdmins'), where('email', 'in', variants)));
          habilitada = !auth.empty;
        }
      } catch {
        habilitada = true; // si no se puede comprobar, no se bloquea por error de red
      }
      return { salaId: uid, isCollaborator: false, habilitada };
    })().then(r => { if (!cancelled) setState({ ...r, isLoading: false }); });
    return () => { cancelled = true; };
  }, [uid, email, firestore, isUserLoading]);

  const value = useMemo(() => state, [state]);
  return <SalaContext.Provider value={value}>{children}</SalaContext.Provider>;
}

/**
 * Igual que useUser(), pero `user.uid` es el ID de la SALA (el dueño), para que un colaborador
 * vea y edite los datos de la sala a la que fue añadido. Mientras se resuelve, `user` es null.
 */
export function useSalaUser(): { user: { uid: string } | null; isUserLoading: boolean } {
  const { user: realUser, isUserLoading } = useUser();
  const ctx = useContext(SalaContext);
  const uid = ctx ? ctx.salaId : (realUser ? realUser.uid : null);
  // El objeto `user` debe tener identidad estable: las consultas de Firestore lo usan como dependencia
  // y, si cambiara en cada render, se re-suscribirían sin fin y las pantallas quedarían cargando.
  const salaUser = useMemo(() => (uid ? { uid } : null), [uid]);
  return {
    user: salaUser,
    isUserLoading: ctx ? isUserLoading || ctx.isLoading : isUserLoading,
  };
}

export function useIsCollaborator(): boolean {
  return useContext(SalaContext)?.isCollaborator === true;
}

/** Si la cuenta no tiene sala propia habilitada (ni es colaboradora), muestra un aviso en vez de la consola. */
export function SalaGate({ children }: { children: ReactNode }) {
  const ctx = useContext(SalaContext);
  if (ctx && !ctx.isLoading && !ctx.habilitada) {
    return (
      <div className="max-w-lg mx-auto mt-10 rounded-lg border bg-card p-6 text-center space-y-3">
        <h2 className="text-xl font-bold font-headline">Tu sala aún no está habilitada</h2>
        <p className="text-sm text-muted-foreground">
          Tu cuenta ya ingresó, pero todavía no tiene una sala propia. Una sala solo se habilita agregando tu correo a la lista de
          administradores autorizados. Si te corresponde, pídeselo a quien administra E-lector.
        </p>
        <p className="text-sm text-muted-foreground">
          Si vienes a colaborar en la sala de otra persona, pídele que te agregue en Configuración, Colaboradores.
        </p>
      </div>
    );
  }
  return <>{children}</>;
}
