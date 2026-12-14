import { toast } from '@/utils/tools'

export const showToast = (message?: string | null) => {
  const text = message?.trim()
  if (text) toast(text)
}
