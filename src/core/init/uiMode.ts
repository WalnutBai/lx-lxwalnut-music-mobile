import { applyOrientationToAll } from '@/navigation'
import { initCarModeWatch } from '@/utils/landscape'

export default async () => {
  await initCarModeWatch(applyOrientationToAll)
}
