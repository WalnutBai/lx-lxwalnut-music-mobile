import { View } from 'react-native';
import { useSettingValue } from '@/store/setting/hook';
import { updateSetting } from '@/core/common';
import { useI18n } from '@/lang';
import CheckBox from '@/components/common/CheckBox';
import styles from './style';

export default ({ inline = false }: { inline?: boolean } = {}) => {
  const t = useI18n();
  const isShowSource = useSettingValue('playDetail.isShowSource');
  const setShowSource = (show: boolean) => {
    updateSetting({ 'playDetail.isShowSource': show });
  };

  return (
    <View style={inline ? [styles.container, styles.containerInline] : styles.container}>
      <View style={styles.content}>
        <CheckBox
          check={isShowSource}
          label={t('play_detail_setting_show_source')}
          onChange={setShowSource}
        />
      </View>
    </View>
  );
};
