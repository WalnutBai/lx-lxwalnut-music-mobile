import { memo, useCallback, useMemo } from 'react';
import { View, TouchableOpacity } from 'react-native';
import { Icon } from '@/components/common/Icon';
import { pop } from '@/navigation';
import Text from '@/components/common/Text';
import { useStatusbarHeight } from '@/store/common/hook';
import { createStyle, toast } from '@/utils/tools';
import { scaleSizeH } from '@/utils/pixelRatio';
import { HEADER_HEIGHT as _HEADER_HEIGHT } from '@/config/constant';
import { useI18n } from '@/lang';
import { useDownloadTasks } from '@/store/download/hook';
import { pauseAllTasks, resumeAllTasks } from '@/core/download';

const HEADER_HEIGHT = scaleSizeH(_HEADER_HEIGHT);

export default memo(({ componentId }: { componentId: string }) => {
  const t = useI18n();
  const statusBarHeight = useStatusbarHeight();
  const tasks = useDownloadTasks();
  const back = () => { void pop(componentId); };

  const hasPausable = useMemo(() => tasks.some(t => t.status === 'downloading' || t.status === 'waiting'), [tasks]);
  const hasResumable = useMemo(() => tasks.some(t => t.status === 'paused' || t.status === 'error'), [tasks]);

  const handlePauseAll = useCallback(() => {
    if (!hasPausable) {
      toast(t('download_all_pause_empty'));
      return;
    }
    pauseAllTasks();
  }, [hasPausable, t]);

  const handleResumeAll = useCallback(() => {
    if (!hasResumable) {
      toast(t('download_all_resume_empty'));
      return;
    }
    resumeAllTasks();
  }, [hasResumable, t]);

  return (
    <View style={{ height: HEADER_HEIGHT + statusBarHeight, paddingTop: statusBarHeight }}>
      <View style={styles.container}>
        <TouchableOpacity onPress={back} style={{ ...styles.button, width: HEADER_HEIGHT }}>
          <Icon name="chevron-left" size={18} />
        </TouchableOpacity>
        <Text numberOfLines={1} size={16} style={styles.title}>下载管理</Text>
        <View style={styles.rightButtons}>
          {hasPausable && (
            <TouchableOpacity onPress={handlePauseAll} style={styles.button}>
              <Icon name="pause" size={18} />
              <Text size={14} style={{ marginLeft: 4 }}>{t('download_all_pause')}</Text>
            </TouchableOpacity>
          )}
          {hasResumable && (
            <TouchableOpacity onPress={handleResumeAll} style={styles.button}>
              <Icon name="play" size={18} />
              <Text size={14} style={{ marginLeft: 4 }}>{t('download_all_resume')}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
});

const styles = createStyle({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    height: '100%',
  },
  button: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 10,
    height: HEADER_HEIGHT,
  },
  title: {
    flex: 1,
    textAlign: 'center',
  },
  rightButtons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    minWidth: HEADER_HEIGHT,
  },
});
