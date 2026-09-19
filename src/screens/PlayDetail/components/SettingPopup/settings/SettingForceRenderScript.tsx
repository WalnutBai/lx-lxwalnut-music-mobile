import { View } from 'react-native';
import { useSettingValue } from '@/store/setting/hook';
import { updateSetting } from '@/core/common';
import { useI18n } from '@/lang';
import CheckBox from '@/components/common/CheckBox';
import styles from './style';

export default ({ inline = false }: { inline?: boolean } = {}) => {
  const t = useI18n();
  const forceRenderScript = useSettingValue('playDetail.forceRenderScript');
  const setForceRenderScript = (force: boolean) => {
    updateSetting({ 'playDetail.forceRenderScript': force });
  };

  return (
    <View style={inline ? [styles.container, styles.containerInline] : styles.container}>
      <View style={styles.content}>
        <CheckBox
          check={forceRenderScript}
          label={t('play_detail_setting_force_render_script')}
          onChange={setForceRenderScript}
        />
      </View>
    </View>
  );
};
