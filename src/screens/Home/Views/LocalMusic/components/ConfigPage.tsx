// 配置页（媒体来源设置）：固定层级
// 开始扫描 → 仅扫描文件夹开关 → 自定义文件夹列表区 → 排除文件夹开关 + 屏蔽文件夹管理区 → 其余扫描参数设置项 → 规则说明
import { useRef, useState } from 'react'
import { View, ScrollView, TouchableOpacity } from 'react-native'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import Button from '@/components/common/Button'
import CheckBox from '@/components/common/CheckBox'
import InputItem from '@/screens/Home/Views/Setting/components/InputItem'
import ChoosePath, { type ChoosePathType } from '@/components/common/ChoosePath'
import { SectionCard } from '@/screens/Home/Views/Setting/components/Section'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import { NativeModules } from 'react-native'
import { requestStoragePermission, confirmDialog, toast } from '@/utils/tools'
import { LM_SETTING_KEYS, LOCAL_MUSIC_DEFAULT_MIN_DURATION } from '../config'
import { startScan, cancelScan, useLocalScanState } from '../store'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'

const MediaStoreModule = (NativeModules as any).MediaStoreModule

export default () => {
  const t = useI18n()
  const theme = useTheme()
  const { isScanning, scanProgress } = useLocalScanState()
  const bottomSafePadding = useBottomPlayerSafePadding()
  // Dock 滚动折叠（X3）：只转发纵向滚动；无 Provider 时返回 undefined，零开销
  // Dock 折叠已删除（2026-10-30），原先为折叠接的 onScroll 转发一并移除

  const onlyScanFolders = useSettingValue(LM_SETTING_KEYS.onlyScanFolders)
  const scanFolders = useSettingValue(LM_SETTING_KEYS.scanFolders)
  const blockFolders = useSettingValue(LM_SETTING_KEYS.blockFolders)
  const blockEnabled = useSettingValue(LM_SETTING_KEYS.blockEnabled)
  const enableDurationFilter = useSettingValue(LM_SETTING_KEYS.enableDurationFilter)
  const minDuration = useSettingValue(LM_SETTING_KEYS.minDuration)
  const useMediaStore = useSettingValue(LM_SETTING_KEYS.useMediaStore)

  const [chooseVisible, setChooseVisible] = useState(false)
  const [dirAction, setDirAction] = useState<'scan' | 'block'>('scan')
  const choosePathRef = useRef<ChoosePathType>(null)

  const handleAddDir = (action: 'scan' | 'block') => {
    setDirAction(action)
    const opts = {
      title: t(action === 'scan' ? 'local_music_choose_scan_dir' : 'local_music_choose_block_dir'),
      dirOnly: true,
    }
    if (chooseVisible) {
      choosePathRef.current?.show(opts)
    } else {
      setChooseVisible(true)
      requestAnimationFrame(() => {
        choosePathRef.current?.show(opts)
      })
    }
  }

  // 添加目录后立即写入最新列表并刷新（实时读 settingState，避免闭包过期导致条目不展示/丢失）
  const onDirConfirm = (path: string) => {
    if (!path) return
    if (dirAction === 'scan') {
      const current = settingState.setting[LM_SETTING_KEYS.scanFolders] || []
      if (!current.includes(path)) {
        void updateSetting({ [LM_SETTING_KEYS.scanFolders]: [...current, path] })
      }
    } else {
      const current = settingState.setting[LM_SETTING_KEYS.blockFolders] || []
      if (!current.includes(path)) {
        void updateSetting({ [LM_SETTING_KEYS.blockFolders]: [...current, path] })
      }
    }
  }

  const handleRemoveDir = (
    key: typeof LM_SETTING_KEYS.scanFolders | typeof LM_SETTING_KEYS.blockFolders,
    path: string
  ) => {
    const current = settingState.setting[key] || []
    void updateSetting({ [key]: current.filter((p) => p !== path) })
  }

  // 点击「开始扫描」瞬间发起系统存储权限请求（首次使用直接弹系统授权框，而非只检查）
  // requestStoragePermission 返回：true=已授权 / null=永不询问 / false=拒绝
  const handleStartScan = () => {
    void requestStoragePermission().then((granted) => {
      if (granted !== true) {
        // 拒绝或永不询问：弹窗引导前往系统设置手动授权
        void confirmDialog({
          message: t('local_music_need_storage_permission'),
          confirmButtonText: t('local_music_goto_setting'),
        }).then((ok) => {
          if (ok && MediaStoreModule?.openAppSettings) MediaStoreModule.openAppSettings()
        })
        return
      }
      void startScan()
    })
  }

  const renderDirList = (list: string[], key: 'scanFolders' | 'blockFolders') =>
    list.length ? (
      <View style={styles.dirList}>
        {list.map((p) => (
          <View key={p} style={styles.dirItem}>
            <Text size={13} numberOfLines={1} color={theme['c-font']} style={{ flex: 1 }}>
              {p}
            </Text>
            <TouchableOpacity
              style={{ paddingHorizontal: 8, paddingVertical: 4 }}
              onPress={() =>
                handleRemoveDir(
                  key === 'scanFolders'
                    ? LM_SETTING_KEYS.scanFolders
                    : LM_SETTING_KEYS.blockFolders,
                  p
                )
              }
            >
              <Icon name="close" color={theme['c-font-label']} size={16} />
            </TouchableOpacity>
          </View>
        ))}
      </View>
    ) : (
      <Text size={12} color={theme['c-font-label']} style={styles.dirEmpty}>
        {t('local_music_dir_empty')}
      </Text>
    )

  return (
    <>
      <ScrollView
        scrollEventThrottle={16}
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: 12,
          paddingTop: 10,
          paddingBottom: bottomSafePadding,
        }}
        keyboardShouldPersistTaps="always"
      >
        <SectionCard contentStyle={styles.configCard}>
          {/* 1. 顶部：开始扫描 + 实时进度 */}
          <Button style={styles.scanBtn} onPress={isScanning ? cancelScan : handleStartScan}>
            <View style={styles.scanBtnInner}>
              <Icon
                name={isScanning ? 'close' : 'download-2'}
                color={theme['c-button-font']}
                size={16}
              />
              <Text color={theme['c-button-font']} size={15}>
                {isScanning
                  ? t('local_music_scan_cancel')
                  : onlyScanFolders || blockEnabled
                    ? t('local_music_scan_start')
                    : t('local_music_scan_full')}
              </Text>
            </View>
          </Button>
          {isScanning && scanProgress ? (
            <Text
              size={12}
              color={theme['c-font-label']}
              style={{ marginTop: 8, lineHeight: 18 }}
              numberOfLines={3}
            >
              {t('local_music_scan_progress', { count: scanProgress.count })}
              {'\n'}
              {scanProgress.currentPath}
            </Text>
          ) : null}
          {!isScanning && scanProgress?.phase === 'done' ? (
            <Text size={12} color={theme['c-font-label']} style={{ marginTop: 8 }}>
              {t('local_music_scan_done', { count: scanProgress.count })}
            </Text>
          ) : null}
          {!isScanning && scanProgress?.phase === 'error' ? (
            <Text size={12} color="#e5484d" style={{ marginTop: 8 }}>
              {t('local_music_scan_error')}
            </Text>
          ) : null}
        </SectionCard>

        <SectionCard contentStyle={styles.configCard}>
          {/* 2. 仅扫描文件夹开关（优先级最高：勾选后自动关闭排除，保证扫描只走白名单） */}
          <View style={styles.checkRow}>
            <CheckBox
              check={onlyScanFolders}
              onChange={(v) => {
                if (v && blockEnabled) toast(t('local_music_only_scan_force_off_block'))
                void updateSetting({
                  [LM_SETTING_KEYS.onlyScanFolders]: v,
                  ...(v ? { [LM_SETTING_KEYS.blockEnabled]: false } : {}),
                })
              }}
              label={t('local_music_only_scan_folders')}
              helpTitle={t('local_music_only_scan_folders')}
              helpDesc={t('local_music_only_scan_folders_tip')}
              marginRight={0}
            />
          </View>
          <View style={styles.blockHeader}>
            <Text size={14} color={theme['c-font']}>
              {t('local_music_section_folders')}
              {scanFolders.length ? `（${scanFolders.length}）` : ''}
            </Text>
            <TouchableOpacity style={styles.addSmallBtn} onPress={() => handleAddDir('scan')}>
              <Icon name="add-music" color={theme['c-primary']} size={16} />
              <Text size={13} color={theme['c-primary']} style={{ marginLeft: 4 }}>
                {t('local_music_add_scan_folder')}
              </Text>
            </TouchableOpacity>
          </View>
          {renderDirList(scanFolders, 'scanFolders')}
        </SectionCard>

        <SectionCard contentStyle={styles.configCard}>
          {/* 3. 排除文件夹开关 + 屏蔽文件夹管理区 */}
          <View style={styles.checkRow}>
            <CheckBox
              check={blockEnabled}
              onChange={(v) => {
                if (v && onlyScanFolders) {
                  toast(t('local_music_exclude_blocked_by_only_scan'))
                  return
                }
                void updateSetting({ [LM_SETTING_KEYS.blockEnabled]: v })
              }}
              label={t('local_music_exclude_folders')}
              helpTitle={t('local_music_exclude_folders')}
              helpDesc={t('local_music_exclude_folders_tip')}
              marginRight={0}
            />
          </View>
          <View style={styles.blockHeader}>
            <Text size={14} color={theme['c-font']}>
              {t('local_music_block_folders')}
              {blockFolders.length ? `（${blockFolders.length}）` : ''}
            </Text>
            <TouchableOpacity style={styles.addSmallBtn} onPress={() => handleAddDir('block')}>
              <Icon name="add-music" color={theme['c-primary']} size={16} />
              <Text size={13} color={theme['c-primary']} style={{ marginLeft: 4 }}>
                {t('local_music_add_block_folder')}
              </Text>
            </TouchableOpacity>
          </View>
          {renderDirList(blockFolders, 'blockFolders')}
        </SectionCard>

        <SectionCard contentStyle={styles.configCard}>
          {/* 4. 其余扫描参数设置项 */}
          <Text size={15} color={theme['c-font']} style={styles.sectionTitle}>
            {t('local_music_section_settings')}
          </Text>
          <View style={styles.settingRow}>
            <CheckBox
              check={enableDurationFilter}
              onChange={(v) => void updateSetting({ [LM_SETTING_KEYS.enableDurationFilter]: v })}
              label={t('local_music_duration_filter')}
              helpTitle={t('local_music_duration_filter')}
              helpDesc={t('local_music_duration_filter_tip')}
              marginRight={0}
            />
          </View>
          {enableDurationFilter ? (
            <InputItem
              label={t('local_music_min_duration')}
              value={String(minDuration || LOCAL_MUSIC_DEFAULT_MIN_DURATION)}
              keyboardType="number-pad"
              onChanged={(text, cb) => {
                const n = parseInt(text.trim(), 10)
                if (!isNaN(n) && n > 0) {
                  void updateSetting({ [LM_SETTING_KEYS.minDuration]: n })
                  cb(String(n))
                } else {
                  cb(String(minDuration || LOCAL_MUSIC_DEFAULT_MIN_DURATION))
                  toast(t('local_music_min_duration_invalid'), 'long')
                }
              }}
            />
          ) : null}
          <View style={styles.settingRow}>
            <CheckBox
              check={useMediaStore}
              onChange={(v) => void updateSetting({ [LM_SETTING_KEYS.useMediaStore]: v })}
              label={t('local_music_use_media_store')}
              helpTitle={t('local_music_use_media_store')}
              helpDesc={t('local_music_use_media_store_tip')}
              marginRight={0}
            />
          </View>
        </SectionCard>
      </ScrollView>
      {chooseVisible ? <ChoosePath ref={choosePathRef} onConfirm={onDirConfirm} /> : null}
    </>
  )
}

const styles = {
  configCard: {
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  scanBtn: {
    marginTop: 4,
  },
  scanBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  sectionTitle: {
    marginTop: 20,
    marginBottom: 10,
    fontWeight: 'bold',
  },
  addSmallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  blockHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    marginBottom: 4,
  },
  checkRow: {
    marginTop: 6,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
  dirList: {
    marginTop: 4,
  },
  dirEmpty: {
    marginTop: 4,
    paddingVertical: 6,
  },
  dirItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 0.5,
    borderBottomColor: 'rgba(128,128,128,0.2)',
  },
}
