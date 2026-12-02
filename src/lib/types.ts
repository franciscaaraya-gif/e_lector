
import { Timestamp } from "firebase/firestore";

export type PollStatus = 'pending' | 'active' | 'closed';
export type PollType = 'simple' | 'multiple';

export type PollOption = {
  id: string;
  text: string;
};

export type Poll = {
  id: string;
  question: string;
  options: PollOption[];
  status: PollStatus;
  pollType: PollType;
  maxSelections?: number;
  groupId?: string;
  /** Elección de cargo: al escribir las opciones se sugieren nombres de voluntarios. */
  eleccionDeCargo?: boolean;
  createdAt: Timestamp;
  activatedAt?: Timestamp;
  closedAt?: Timestamp;
  adminId: string;
};

export type Admin = {
  id: string;
  email: string;
  isBombero?: boolean;
  /** Si es true, los votantes necesitan su enlace personal para votar. Por defecto false. */
  requiereEnlacePersonal?: boolean;
};

export type VoterInfo = {
  id: string;
  nombre: string;
  apellido: string;
  enabled: boolean;
};

export type VoterGroup = {
  id:string;
  name: string;
  adminId: string;
  voters: VoterInfo[];
  createdAt: Timestamp;
};

export type Vote = {
    id: string;
    pollId: string;
    selectedOptions: string[];
    adminId: string;
    createdAt: Timestamp;
}

export type VoterStatus = {
  id: string; 
  voterId: string; 
  pollId: string;
  hasVoted: boolean;
  adminId: string;
  enabled?: boolean;
  nombre?: string; 
  apellido?: string; 
  /** Se agregó al registro después de asignar el grupo (al actualizar el registro con el grupo). */
  agregadoDespues?: boolean;
};

export type PollLookup = {
  adminId: string;
};

export type AuthorizedAdmin = {
  email: string;
};

export type Sala = {
  id: string;
  name: string;
  adminId: string;
};

export type ListaCompletaItem = {
  id: string;
  adminId: string;
  nombres: string;
  apellidos: string;
  tipo: string;
  ci?: string;
  regGeneral?: string;
  rfid?: string;
  compania?: string;
  grupoSangre?: string;
  donante?: string;
  alergias?: string;
  cargo?: string;
  calidad?: string;
};

export type Collaborator = {
  id: string;
  email: string;
  addedAt: Timestamp;
};

export type OrdenLista = {
  id: string;
  adminId: string;
  tipo: string;
  orden: number;
  metodo: 'apellidos_asc' | 'carga' | 'registro' | 'jerarquia';
};

export type PollTemplate = {
    id: string;
    adminId: string;
    name: string;
    question: string;
    pollType: 'simple' | 'multiple';
    maxSelections?: number;
    eleccionDeCargo?: boolean;
};

/** Enlace personal retirado por un voluntario (solo guarda la huella del código). */
export type VoterLink = {
  id: string;
  adminId: string;
  voterId: string;
  tokenHash: string;
  retiradoAt?: Timestamp;
};
