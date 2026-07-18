import { memo, useCallback, useEffect, useMemo } from 'react';
import { View, FlatList, TouchableOpacity } from 'react-native';
import PageContent from '@/components/PageContent';
import Header from './Header';
import ListItem from './ListItem';
import { useDownloadTasks } from '@/store/download/hook';
import { createStyle } from '@/utils/tools';
import { setComponentId } from '@/core/common';
import { removeTask, resumeAllTasks } from '@/core/download';
import { useTheme } from '@/store/theme/hook';
import { Icon } from '@/components/common/Icon';
import Text from '@/components/common/Text';

export default memo(({ componentId }: { componentId: string }) => {
  useEffect(() => {
    setComponentId('DOWNLOAD_MANAGER', componentId);
  }, [componentId]);

  const tasks = useDownloadTasks();
  const theme = useTheme();

  const hasResumable = useMemo(
    () => tasks.some(t => t.status === 'paused' || t.status === 'error'),
    [tasks],
  );

  const handleRemove = useCallback((id: string) => {
    removeTask(id);
  }, []);

  const handleResumeAll = useCallback(() => {
    resumeAllTasks();
  }, []);

  return (
    <PageContent>
      <View style={styles.container}>
        <Header componentId={componentId} />
        {hasResumable && (
          <TouchableOpacity onPress={handleResumeAll} style={[styles.resumeAllBar, { backgroundColor: theme['c-primary-background'] }]}>
            <Icon name="play-outline" size={16} color={theme['c-primary']} />
            <Text size={14} color={theme['c-primary']}>全部继续</Text>
          </TouchableOpacity>
        )}
        <FlatList
          data={tasks}
          renderItem={({ item }) => (
            <ListItem
              task={item}
              onRemove={handleRemove}
            />
          )}
          keyExtractor={item => item.id}
        />
      </View>
    </PageContent>
  );
});

const styles = createStyle({
  container: {
    flex: 1,
  },
  resumeAllBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginHorizontal: 15,
    marginTop: 8,
    paddingVertical: 10,
    borderRadius: 8,
  },
});
