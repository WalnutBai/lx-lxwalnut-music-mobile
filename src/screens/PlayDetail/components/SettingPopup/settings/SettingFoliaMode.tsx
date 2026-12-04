import { StyleSheet, TouchableOpacity, View } from 'react-native'
import CheckBox from '@/components/common/CheckBox'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import settingState from '@/store/setting/state'
import { toast } from '@/utils/tools'
import { useFoliaAssets } from '../../../folia/FoliaSurface'
import { FOLIA_MODES, normalizeFoliaRandomModes, type FoliaMode } from '../../../folia/playback'
import Text from '../PopupText'
import AlignRow from './AlignRow'

const MODES = ['native', ...FOLIA_MODES] as const
const OPTIONS = ['native', 'random', ...FOLIA_MODES] as const

export default function SettingFoliaMode() {
  const t = useI18n()
  const value = useSettingValue('playDetail.foliaMode')
  const random = useSettingValue('playDetail.foliaRandom')
  const pool = useSettingValue('playDetail.foliaRandomModes')
  const available = useFoliaAssets()
  if (!available) return null

  const candidates = normalizeFoliaRandomModes(pool)
  const setCandidate = (mode: FoliaMode, checked: boolean) => {
    const current = normalizeFoliaRandomModes(settingState.setting['playDetail.foliaRandomModes'])
    const next = checked ? [...current, mode] : current.filter((candidate) => candidate !== mode)
    if (!next.length) {
      toast(t('play_detail_setting_folia_random_keep_one'), 'short')
      return
    }
    updateSetting({ 'playDetail.foliaRandomModes': normalizeFoliaRandomModes(next) })
  }

  return (
    <>
      <AlignRow
        label={t('play_detail_setting_folia_mode')}
        options={OPTIONS.map((id) => ({ id, label: t(`play_detail_setting_folia_${id}`) }))}
        activeId={random ? 'random' : value}
        onSelect={(id) => {
          if (id === 'random') {
            updateSetting({ 'playDetail.foliaRandom': true })
            return
          }
          const selected = MODES.find((mode) => mode === id)
          if (selected) updateSetting({ 'playDetail.foliaMode': selected, 'playDetail.foliaRandom': false })
        }}
      />
      {random ? (
        <View style={styles.pool}>
          <View style={styles.header}>
            <Text size={13}>
              {t('play_detail_setting_folia_random_pool', { selected: candidates.length, total: FOLIA_MODES.length })}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ disabled: candidates.length === FOLIA_MODES.length }}
              disabled={candidates.length === FOLIA_MODES.length}
              onPress={() => updateSetting({ 'playDetail.foliaRandomModes': [...FOLIA_MODES] })}
            >
              <Text size={13}>{t('list_select_all')}</Text>
            </TouchableOpacity>
          </View>
          <Text size={13}>
            {t('play_detail_setting_folia_random_current', { style: t(`play_detail_setting_folia_${value}`) })}
          </Text>
          <View style={styles.candidates}>
            {FOLIA_MODES.map((mode) => (
              <View key={mode} style={styles.candidate}>
                <CheckBox
                  check={candidates.includes(mode)}
                  label={t(`play_detail_setting_folia_${mode}`)}
                  onChange={(checked) => setCandidate(mode, checked)}
                />
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  pool: { paddingBottom: 8, gap: 6 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  candidates: { flexDirection: 'row', flexWrap: 'wrap' },
  candidate: { width: '50%' },
})
