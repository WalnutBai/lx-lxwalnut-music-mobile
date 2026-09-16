import { View } from 'react-native';
import { useSettingValue } from '@/store/setting/hook';
import { updateSetting } from '@/core/common';
import { useI18n } from '@/lang';
import CheckBox from '@/components/common/CheckBox';
import styles from './style';

export default ({ inline = false }: { inline?: boolean } = {}) => {
  const t = useI18n();
  const isShowAlbumName = useSettingValue('playDetail.isShowAlbumName');
  const setShowAlbumName = (show: boolean) => {
    updateSetting({ 'playDetail.isShowAlbumName': show });
  };

  return (
    <View style={inline ? [styles.container, styles.containerInline] : styles.container}>
      <View style={styles.content}>
        <CheckBox
          check={isShowAlbumName}
          label={t('play_detail_setting_show_album')}
          onChange={setShowAlbumName}
        />
      </View>
    </View>
  );
};
