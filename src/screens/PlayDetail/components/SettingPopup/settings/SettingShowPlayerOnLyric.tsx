import { View } from 'react-native';
import { useSettingValue } from '@/store/setting/hook';
import { updateSetting } from '@/core/common';
import { useI18n } from '@/lang';
import CheckBox from '@/components/common/CheckBox';
import styles from './style';

export default () => {
  const t = useI18n();
  const isShowPlayer = useSettingValue('playDetail.isShowPlayerOnLyric');
  const setShowPlayer = (show: boolean) => {
    updateSetting({ 'playDetail.isShowPlayerOnLyric': show });
  };

  return (
    <View style={styles.container}>
      <View style={styles.content}>
        <CheckBox
          check={isShowPlayer}
          label={t('play_detail_setting_show_player_on_lyric')}
          onChange={setShowPlayer}
        />
      </View>
    </View>
  );
};
