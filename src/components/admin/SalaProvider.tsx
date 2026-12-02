'use client';

import { createContext, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import { collectionGroup, getDocs, limit, query, where } from 'firebase/firestore';
import { useFirestore, useUser } from '@/firebase';

/**
 * Sala (administrador dueño) sobre la que trabaja la sesión actual.
 * - Un administrador trabaja sobre su propia sala.
 * - Un colaborador (añadido en Configuración > Colaboradores) trabaja sobre la sala de quien lo añadió.
 */
type SalaState = { salaId: string | null; isLoading: boolean; isCollaborator: boolean };

const SalaContext = createContext<SalaState | null>(null);

export function SalaProvider({ children }: { children: ReactNode }) {
  const { user, isUserLoading } = useUser();
  const firestore = useFirestore();
  const [state, setState] = useState<SalaState>({ salaId: null, isLoading: true, isCollaborator: false });

  const uid = user && !user.isAnonymous ? user.uid : null;

  useEffect(() => {
    if (isUserLoading) return;
    if (!uid || !firestore) {
      setState({ salaId: null, isLoading: !!uid && !firestore, isCollaborator: false });
      return;
    }
    let cancelled = false;
    setState(s => ({ ...s, isLoading: true }));
    getDocs(query(collectionGroup(firestore, 'collaborators'), where('id', '==', uid), limit(1)))
      .then(snap => {
        if (cancelled) return;
        const ownerId = snap.empty ? null : snap.docs[0].ref.parent.parent?.id ?? null;
        setState({ salaId: ownerId || uid, isLoading: false, isCollaborator: !!ownerId && ownerId !== uid });
      })
      .catch(() => {
        // Si no se puede consultar, se trabaja sobre la sala propia
        if (!cancelled) setState({ salaId: uid, isLoading: false, isCollaborator: false });
      });
    return () => { cancelled = true; };
  }, [uid, firestore, isUserLoading]);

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
  if (!ctx) {
    return { user: realUser ? { uid: realUser.uid } : null, isUserLoading };
  }
  return {
    user: ctx.salaId ? { uid: ctx.salaId } : null,
    isUserLoading: isUserLoading || ctx.isLoading,
  };
}

export function useIsCollaborator(): boolean {
  return useContext(SalaContext)?.isCollaborator === true;
}
