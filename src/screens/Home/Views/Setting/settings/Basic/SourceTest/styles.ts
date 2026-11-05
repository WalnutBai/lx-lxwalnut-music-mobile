import { StyleSheet } from 'react-native'

export const styles = StyleSheet.create({
  container: {
    marginTop: 16,
    padding: 16,
    borderRadius: 12,
  },
  standaloneContainer: {
    marginTop: 0,
    padding: 0,
    borderRadius: 0,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
    letterSpacing: 0.3,
    flex: 1,
  },
  iconContainer: {
    paddingHorizontal: 8,
  },
  desc: {
    fontSize: 13,
    opacity: 0.6,
    marginBottom: 16,
    lineHeight: 18,
  },
  keywordsSection: {
    // 卡片自身已有内距，这里不再额外留白（否则卡内上下不对称）
    marginBottom: 0,
  },
  sectionTitle: {
    fontSize: 14,
    marginBottom: 10,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  /*
    行布局对齐（2026-11-03「整个界面视觉对齐」）：
      · 标签统一宽 72（原来搜索行 42 / 选项行 72 / 设置行不定宽 → 三种右边缘）
      · 输入框统一 高 40 / 圆角 8 / 无下划线（原来两种写法：下划线 + 透明底）
      · 行间距统一 10
  */
  keywordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    flexWrap: 'nowrap',
  },

  sourceLabel: {
    width: 72,
    fontSize: 14,
    fontWeight: '500',
    flexShrink: 0,
  },

  keywordContainer: {
    flex: 1,
    minWidth: 0,
    marginRight: 8,
    zIndex: 1,
  },

  keywordInput: {
    width: '100%',
    height: 40,
    paddingHorizontal: 10,
    paddingVertical: 0,
    fontSize: 14,
    borderRadius: 8,
    textAlignVertical: 'center',
    zIndex: 2,
  },

  singleTestBtnContainer: {
    flexShrink: 0,
    zIndex: 1,
  },

  singleTestBtn: {
    // 与输入框同高（40），宽度固定，行内三段（标签 / 输入 / 按钮）右边缘才对得齐
    width: 56,
    height: 40,
    backgroundColor: '#4A90D9',
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },

  singleTestBtnDisabled: {
    opacity: 0.5,
  },

  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },

  startTestBtn: {
    // 居中排布，固定最小宽度（原来 flex:1 会把两颗按钮拉满整行）
    minWidth: 104,
    height: 40,
    backgroundColor: '#4A90D9',
    borderRadius: 10,
    overflow: 'hidden',
  },

  stopTestBtn: {
    minWidth: 104,
    height: 40,
    backgroundColor: '#E74C3C',
    borderRadius: 10,
    overflow: 'hidden',
  },

  disabledBtn: {
    opacity: 0.5,
  },

  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 10,
  },

  settingsRowCompact: {
    // 四行之间留 8：紧贴会像一整块输入框，看着"连成一片"
    marginTop: 8,
  },

  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 6,
    // 三组单选行间距统一 10（原来 12 / 2 / 2 三种）
    marginTop: 10,
    // 允许换行：窄屏下第二个/第三个勾选项自动折到下一行，文案不会被压成"串 / 并"
    flexWrap: 'wrap',
  },

  checkboxRowCompact: {
    marginTop: 0,
    marginBottom: 0,
  },

  checkboxRowTight: {
    marginTop: 0,
  },

  optionGroupLabel: {
    fontSize: 13,
    color: '#666666',
    width: 80,
    flexShrink: 0,
  },

  settingsLabel: {
    fontSize: 13,
    color: '#666666',
    // 占满左侧剩余宽度：文案完整显示（"测试超时（秒）"不再被截成"测试超时(..."）
    flex: 1,
    minWidth: 0,
    marginRight: 12,
    flexShrink: 1,
  },

  settingsInput: {
    width: 72,
    height: 40,
    paddingHorizontal: 10,
    paddingVertical: 0,
    fontSize: 16,
    borderRadius: 8,
    textAlign: 'center',
    textAlignVertical: 'center',
    alignSelf: 'center',
  },

  logBtn: {
    height: 36,
    paddingHorizontal: 14,
    backgroundColor: '#7F8C8D',
    borderRadius: 10,
    overflow: 'hidden',
  },
  elapsedTimeText: {
    fontSize: 12,
    opacity: 0.6,
  },
  resultSection: {
    marginTop: 24,
  },
  resultHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  clearResultBtn: {
    height: 28,
    paddingHorizontal: 12,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: '#E74C3C',
    borderRadius: 4,
  },
  resultList: {
    backgroundColor: 'rgba(128, 128, 128, 0.05)',
    borderRadius: 10,
    padding: 10,
  },
  resultItem: {
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(128, 128, 128, 0.12)',
  },
  resultHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  resultName: {
    fontSize: 15,
    fontWeight: '600',
  },
  resultStatus: {
    fontSize: 14,
    fontWeight: '700',
  },
  resultSong: {
    fontSize: 12,
    marginBottom: 3,
    opacity: 0.65,
  },
  resultMessage: {
    fontSize: 13,
    marginBottom: 6,
  },
  qualityBadge: {
    display: 'inline-block',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  qualityBadgeText: {
    fontSize: 13,
    color: '#fff',
    fontWeight: '600',
  },
  bucketContainer: {
    marginTop: 8,
    paddingTop: 4,
    paddingBottom: 8,
    paddingLeft: 10,
    paddingRight: 10,
    // 底色由渲染处给（不透明的 solidTint）；这里不再留半透明默认值，避免两层叠加
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: 'transparent',
  },
  fullResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
  },
  /** 左侧档位名的小方块（2026-11-03：用它自己的音质色包起来） */
  qualityChip: {
    minWidth: 60,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
  },
  fullResultQuality: {
    fontSize: 12,
    fontWeight: '600',
  },
  fullResultArrow: {
    fontSize: 12,
    color: 'rgba(0, 0, 0, 0.3)',
  },
  tierBadge: {
    flexShrink: 1,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
  },
  tierBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  bucketRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 6,
    marginTop: 8,
    marginBottom: 6,
  },
  bucketCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
  },
  bucketCellEmpty: {
    opacity: 0.7,
  },
  bucketLabel: {
    fontSize: 11,
    lineHeight: 14,
  },
  bucketCount: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 19,
  },
  tiersSummary: {
    fontSize: 11,
    marginBottom: 4,
  },
  historyItem: {
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  historyTime: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 2,
  },
  historyMeta: {
    fontSize: 12,
    marginBottom: 2,
  },
  historyBackBtn: {
    paddingVertical: 6,
    marginBottom: 4,
  },
  /** 「复制日志」按钮所在行（原来这里是一块嵌套滚动的日志文本） */
  historyLogActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  /** 与「新建歌单」同款胶囊（底色/描边由渲染处给） */
  logPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  errorContainer: {
    marginTop: 8,
    padding: 10,
    backgroundColor: 'rgba(231, 76, 60, 0.1)',
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#E74C3C',
  },
  errorText: {
    fontSize: 12,
    lineHeight: 18,
    color: '#C0392B',
  },
  testingContainer: {
    marginTop: 8,
    padding: 10,
    backgroundColor: 'rgba(255, 193, 7, 0.12)',
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#F39C12',
  },
  testingText: {
    fontSize: 12,
    lineHeight: 18,
    color: '#D35400',
  },
  logContent: {
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'column',
  },
})
