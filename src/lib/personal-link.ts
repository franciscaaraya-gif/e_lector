import { Firestore, doc, getDoc } from 'firebase/firestore';

/**
 * Enlace personal de votación, POR GRUPO (reunión).
 * Cada voluntario retira UNA vez su enlace para un grupo. El enlace contiene un código aleatorio;
 * en la base de datos solo se guarda su huella SHA-256. La huella no permite reconstruir el enlace.
 * Si un grupo exige enlace personal (interruptor dentro del grupo), solo con él se vota en las
 * votaciones de ese grupo.
 */

/** Clave de la persona: el N° de registro sin ceros a la izquierda ni caracteres raros. */
export function linkKey(voterId: string): string {
  return String(voterId ?? '').trim().replace(/[^a-zA-Z0-9]/g, '').replace(/^0+/, '');
}

/** ID del documento del enlace: grupo + persona. */
export function linkDocId(groupId: string, voterId: string): string {
  return `${groupId}_${linkKey(voterId)}`;
}

export function generateToken(): string {
  const bytes = new Uint8Array(16); // 128 bits
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export async function hashToken(token: string): Promise<string> {
  const data = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

/** ¿Este grupo exige enlace personal? Por defecto NO. Si no se puede leer, se exige (más seguro). */
export async function isLinkRequiredForGroup(firestore: Firestore, adminId: string, groupId: string | undefined | null): Promise<boolean> {
  if (!groupId) return false;
  try {
    const snap = await getDoc(doc(firestore, 'admins', adminId, 'enlaceGrupos', groupId));
    return snap.exists() && snap.data()?.requiere === true;
  } catch {
    return true;
  }
}

/** ¿El código coincide con el enlace retirado por esta persona en este grupo? */
export async function verifyPersonalToken(
  firestore: Firestore,
  adminId: string,
  groupId: string,
  voterId: string,
  token: string | null | undefined
): Promise<boolean> {
  if (!token || !voterId || !groupId) return false;
  const key = linkKey(voterId);
  if (!key) return false;
  const snap = await getDoc(doc(firestore, 'admins', adminId, 'voterLinks', linkDocId(groupId, voterId)));
  if (!snap.exists()) return false;
  const saved = snap.data()?.tokenHash;
  return typeof saved === 'string' && saved === (await hashToken(token));
}

/** Guardado en el teléfono para poder retomar sin pedir nada. Uno por grupo. */
const storeKey = (salaId: string, groupId: string) => `elector:enlace:${salaId}:${groupId}`;

export function saveStoredLink(salaId: string, groupId: string, voterId: string, token: string) {
  try { localStorage.setItem(storeKey(salaId, groupId), JSON.stringify({ voterId, token })); } catch { /* sin almacenamiento */ }
}

export function readStoredLink(salaId: string, groupId: string): { voterId: string; token: string } | null {
  try {
    const raw = localStorage.getItem(storeKey(salaId, groupId));
    if (!raw) return null;
    const v = JSON.parse(raw);
    return v?.voterId && v?.token ? v : null;
  } catch { return null; }
}

export function clearStoredLink(salaId: string, groupId: string) {
  try { localStorage.removeItem(storeKey(salaId, groupId)); } catch { /* sin almacenamiento */ }
}
