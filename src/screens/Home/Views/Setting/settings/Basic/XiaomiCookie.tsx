import { useSettingValue } from '@/store/setting/hook';
import { updateSetting } from '@/core/common';
import InputItem from '../../components/InputItem';
import { createStyle, toast } from '@/utils/tools';
import { memo, useCallback, useEffect } from 'react';
import { View } from 'react-native';
import { useI18n } from '@/lang';

export default memo(() => {
  const t = useI18n();
  const xiaomiCookie = useSettingValue('common.xiaomi_cookie');

  const handleXiaomiCookieChanged = useCallback(
    (text: string) => {
      updateSetting({ 'common.xiaomi_cookie': text });
      if (text && text.length > 50) {
        toast(t('setting_basic_xiaomi_cookie') + ' ' + t('saved'));
      }
    },
    [t],
  );

  useEffect(() => {
    const handleCookieSet = (cookie: string) => {
      updateSetting({ 'common.xiaomi_cookie': cookie });
    };

    global.app_event.on('xiaomi-cookie-set', handleCookieSet);
    return () => {
      global.app_event.off('xiaomi-cookie-set', handleCookieSet);
    };
  }, []);

  return (
    <View style={styles.content}>
      <InputItem
        value={xiaomiCookie}
        label={t('setting_basic_xiaomi_cookie')}
        onChanged={handleXiaomiCookieChanged}
        placeholder={t('setting_basic_xiaomi_cookie_placeholder')}
      />
    </View>
  );
});

const styles = createStyle({
  content: {
    // marginTop: 10,
  },
});
