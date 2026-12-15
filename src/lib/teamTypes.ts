import { AppRoleName } from '../types/database';

export interface DirectoryPerson {
  id: string;
  fullName: string;
  email: string;
  role: AppRoleName;
  isActive: boolean;
  phone?: string;
}

/** A crew is only a named group of people. */
export interface CrewRecord {
  id: string;
  name: string;
  memberIds: string[];
  isActive: boolean;
  createdAt: string;
}

export interface CrewResult {
  ok: boolean;
  crew?: CrewRecord;
  error?: string;
}
