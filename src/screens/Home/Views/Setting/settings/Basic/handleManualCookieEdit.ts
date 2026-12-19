import type { ManualCookieResult } from '@/core/manualCookieReplacement'
import settingState from '@/store/setting/state'
import { toast } from '@/utils/tools'

export const handleManualCookieEdit = (
  platform: 'wy' | 'tx',
  pending: Promise<ManualCookieResult> | undefined,
  restore: (value: string) => void
) => {
  void pending?.then((result) => {
    if (result === 'stale') return
    const cookie = settingState.setting[platform === 'wy' ? 'common.wy_cookie' : 'common.tx_cookie']
    restore(cookie)
    if (result === 'saved') {
      if (cookie) toast('Cookie 已保存')
    } else {
      toast(result === 'invalid' ? 'Cookie 无效，已撤销替换' : '暂无法验证')
    }
  })
}
