import { getData, saveData } from '@/plugins/storage'

export interface BackupRecord {
  id: string
  time: number
  action: 'import' | 'export'
  label?: string
  size?: number
}

const STORAGE_KEY = 'backupHistory.v1'
const LIMIT = 30

let cache: BackupRecord[] = []
const listeners = new Set<(list: BackupRecord[]) => void>()

const notify = () => {
  for (const listener of listeners) listener(cache)
}

const persist = () => {
  void saveData(STORAGE_KEY, cache)
}

export const loadBackupHistory = async (): Promise<BackupRecord[]> => {
  const stored = await getData<BackupRecord[]>(STORAGE_KEY)
  cache = Array.isArray(stored) ? stored : []
  notify()
  return cache
}

export const getBackupHistory = (): BackupRecord[] => cache

export const subscribeBackupHistory = (listener: (list: BackupRecord[]) => void): (() => void) => {
  listeners.add(listener)
  listener(cache)
  return () => {
    listeners.delete(listener)
  }
}

export const addBackupRecord = (
  record: Omit<BackupRecord, 'id' | 'time'> & { id?: string; time?: number }
): void => {
  const next: BackupRecord = {
    id: record.id ?? `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    time: record.time ?? Date.now(),
    action: record.action,
    label: record.label,
    size: record.size,
  }
  cache = [next, ...cache].slice(0, LIMIT)
  notify()
  persist()
}

export const clearBackupHistory = (): void => {
  cache = []
  notify()
  persist()
}

export const formatBackupTime = (time: number): string => {
  if (!time) return '--'
  const d = new Date(time)
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  if (d.toDateString() === now.toDateString()) return `今天 ${hm}`
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`
}
