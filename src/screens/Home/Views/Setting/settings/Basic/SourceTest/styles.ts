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
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 14,
    marginBottom: 10,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  keywordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    backgroundColor: 'rgba(128, 128, 128, 0.05)',
    borderRadius: 10,
    padding: 6,
    flexWrap: 'nowrap',
  },

  sourceLabel: {
    width: 42,
    fontSize: 14,
    fontWeight: '500',
    flexShrink: 0,
  },

  keywordContainer: {
    flex: 1,
    minWidth: 0,
    marginRight: 6,
    zIndex: 1,
  },

  keywordInput: {
    width: '100%',
    minHeight: 44,
    paddingHorizontal: 4,
    paddingVertical: 8,
    fontSize: 14,
    textAlignVertical: 'center',
    backgroundColor: 'transparent',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(128, 128, 128, 0.3)',
    zIndex: 2,
  },

  singleTestBtnContainer: {
    flexShrink: 0,
    zIndex: 1,
  },

  singleTestBtn: {
    paddingHorizontal: 10,
    height: 30,
    backgroundColor: '#4A90D9',
    borderRadius: 6,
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
    flex: 1,
    height: 44,
    backgroundColor: '#4A90D9',
    borderRadius: 10,
    overflow: 'hidden',
  },

  stopTestBtn: {
    flex: 1,
    height: 44,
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
    marginTop: 0,
  },

  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    flexWrap: 'nowrap',
  },

  checkboxRowCompact: {
    marginTop: 2,
    marginBottom: 12,
  },

  optionGroupLabel: {
    fontSize: 13,
    color: '#666666',
    width: 72,
    flexShrink: 0,
  },

  settingsLabel: {
    fontSize: 13,
    color: '#666666',
    flexShrink: 0,
  },

  settingsInput: {
    width: 70,
    minHeight: 40,
    paddingHorizontal: 6,
    paddingVertical: 8,
    fontSize: 16,
    textAlign: 'center',
    textAlignVertical: 'center',
    backgroundColor: 'transparent',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(128, 128, 128, 0.3)',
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
  fullResultContainer: {
    marginTop: 8,
    padding: 10,
    backgroundColor: 'rgba(255, 193, 7, 0.12)',
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#F39C12',
  },
  fullResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
  },
  fullResultQuality: {
    fontSize: 12,
    fontWeight: '600',
    minWidth: 60,
  },
  fullResultArrow: {
    fontSize: 12,
    color: 'rgba(0, 0, 0, 0.3)',
  },
  fullResultActual: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 0,
  },
  fullStatsBarText: {
    fontSize: 7,
    fontWeight: '600',
    marginBottom: 4,
  },
  warningContainer: {
    marginTop: 8,
    padding: 10,
    backgroundColor: 'rgba(255, 193, 7, 0.12)',
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#F39C12',
  },
  warningText: {
    fontSize: 12,
    lineHeight: 18,
    color: '#D35400',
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
