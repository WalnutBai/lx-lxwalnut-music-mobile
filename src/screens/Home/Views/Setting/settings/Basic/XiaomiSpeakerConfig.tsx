import { useCallback, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { useSettingValue } from '@/store/setting/hook';
import { updateSetting } from '@/core/common';
import InputItem from '../../components/InputItem';
import { createStyle, toast } from '@/utils/tools';
import { useI18n } from '@/lang';
import Button from '../../components/Button';
import { getLogs } from '@/utils/log';
import { showXiaoaiDeviceModal } from '@/navigation';
import {
  fetchXiaomiDevices,
  stopXiaomiSpeaker,
  resumeXiaomiSpeaker,
  fetchXiaomiPlayerStatus,
  setXiaomiVolume,
} from '@/core/xiaomusic/push';
import { XiaomiNotLoggedInError } from '@/core/xiaomusic/xiaomiCloud';

export default function XiaomiSpeakerConfig() {
  const t = useI18n();
  const did = useSettingValue('common.xiaomusic_did');

  const [statusText, setStatusText] = useState('');
  const [logText, setLogText] = useState('');
  const [busy, setBusy] = useState(false);

  const handleFetchDevices = useCallback(async () => {
    try {
      const devices = await fetchXiaomiDevices();
      if (!devices.length) {
        setStatusText(t('xiaomusic_no_device'));
        toast(t('xiaomusic_no_device'));
        return;
      }
      const msg = `${t('xiaomusic_device_found')}：${devices.map(d => d.name).join('、')}`;
      setStatusText(msg);
      toast(msg);
      // 无论单台还是多台，都弹出设备列表让用户确认要控制的音箱
      void showXiaoaiDeviceModal(devices);
    } catch (err: any) {
      // 未登录/未配置小米账号：静默处理，不弹「获取设备列表失败…」提示
      if (err instanceof XiaomiNotLoggedInError) return;
      const detail = t('xiaomusic_fetch_fail') + (err?.message || String(err));
      setStatusText(detail);
      toast(detail);
    }
  }, [t]);

  const handleStop = useCallback(async () => {
    setBusy(true);
    try {
      await stopXiaomiSpeaker();
    } finally {
      setBusy(false);
    }
  }, []);

  const handleResume = useCallback(async () => {
    setBusy(true);
    try {
      await resumeXiaomiSpeaker();
    } finally {
      setBusy(false);
    }
  }, []);

  const handleStatus = useCallback(async () => {
    setBusy(true);
    try {
      const s = await fetchXiaomiPlayerStatus();
      if (!s) {
        setStatusText(t('xiaomusic_status_err'));
        return;
      }
      const playing = s.status === 1;
      const stateLabel = playing
        ? t('xiaomusic_status_playing')
        : `${t('xiaomusic_status_stopped')} (status ${s.status})`;
      const vol = s.volume ?? 0;
      setStatusText(`${stateLabel} · ${t('xiaomusic_status_volume')} ${vol}`);
    } finally {
      setBusy(false);
    }
  }, [t]);

  const handleVolume = useCallback(async (delta: number) => {
    setBusy(true);
    try {
      const cur = Number((await fetchXiaomiPlayerStatus())?.volume ?? 0);
      await setXiaomiVolume(cur + delta);
      handleStatus();
    } finally {
      setBusy(false);
    }
  }, [handleStatus]);

  const handleViewLog = useCallback(async () => {
    try {
      const text = await getLogs();
      if (!text) {
        setLogText(t('xiaomusic_no_log'));
        return;
      }
      const lines = text.split('\n');
      setLogText(lines.slice(-80).join('\n'));
      setStatusText(t('xiaomusic_log_shown'));
    } catch (err: any) {
      setLogText(t('xiaomusic_log_read_fail') + (err?.message || String(err)));
    }
  }, [t]);

  return (
    <View style={styles.content}>
      <Text style={styles.hint}>{t('xiaomusic_cloud_hint')}</Text>
      <InputItem
        value={did}
        label={t('xiaomusic_did')}
        onChanged={(v) => updateSetting({ 'common.xiaomusic_did': v })}
        placeholder={t('xiaomusic_did_placeholder')}
      />
      <View style={styles.btnRow}>
        <Button onPress={handleFetchDevices}>{t('xiaomusic_fetch_devices')}</Button>
      </View>

      <Text style={styles.sectionTitle}>{t('xiaomusic_control_title')}</Text>
      <View style={styles.btnGrid}>
        <Button onPress={handleStop} disabled={busy}>{t('xiaomusic_btn_stop')}</Button>
        <Button onPress={handleResume} disabled={busy}>{t('xiaomusic_btn_resume')}</Button>
      </View>
      <View style={styles.btnGrid}>
        <Button onPress={() => handleVolume(-10)} disabled={busy}>{t('xiaomusic_btn_vol_down')}</Button>
        <Button onPress={() => handleVolume(10)} disabled={busy}>{t('xiaomusic_btn_vol_up')}</Button>
        <Button onPress={handleStatus} disabled={busy}>{t('xiaomusic_btn_status')}</Button>
      </View>

      <View style={styles.btnRow}>
        <Button onPress={handleViewLog}>{t('xiaomusic_view_log')}</Button>
      </View>

      {statusText ? <Text style={styles.status}>{statusText}</Text> : null}
      {logText ? (
        <ScrollView style={styles.logBox}>
          <Text style={styles.logText} selectable>{logText}</Text>
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = createStyle({
  content: {
    marginTop: 10,
  },
  hint: {
    paddingHorizontal: 20,
    marginBottom: 6,
    fontSize: 13,
    color: '#888',
  },
  btnRow: {
    paddingHorizontal: 20,
    marginTop: 6,
  },
  sectionTitle: {
    paddingHorizontal: 20,
    marginTop: 16,
    marginBottom: 6,
    fontSize: 14,
    color: '#888',
  },
  btnGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 14,
    gap: 8,
  },
  status: {
    paddingHorizontal: 20,
    marginTop: 10,
    fontSize: 14,
    color: '#555',
  },
  logBox: {
    marginTop: 10,
    marginHorizontal: 20,
    maxHeight: 240,
    backgroundColor: '#111',
    borderRadius: 6,
  },
  logText: {
    padding: 10,
    fontSize: 11,
    lineHeight: 15,
    color: '#0f0',
    fontFamily: 'monospace',
  },
});
