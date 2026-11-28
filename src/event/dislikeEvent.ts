import { addDislikeInfo, clearDislikeInfo, overwirteDislikeInfo } from '@/utils/dislikeManage'
import Event from './Event'
import { saveDislikeListRules } from '@/utils/data'
import { setDislikeInfo } from '@/core/dislikeList'

const updateList = async (dislikeInfo: LX.Dislike.DislikeInfo) => {
  await saveDislikeListRules(dislikeInfo.rules)
  setDislikeInfo(dislikeInfo)
}

export class DislikeEvent extends Event {
  dislike_changed() {
    this.emit('dislike_changed')
  }

  async dislike_data_overwrite(dislikeData: LX.Dislike.DislikeRules, isRemote: boolean = false) {
    const dislikeInfo = await overwirteDislikeInfo(dislikeData)
    await updateList(dislikeInfo)
    this.emit('dislike_data_overwrite', dislikeData, isRemote)
    this.dislike_changed()
  }

  async dislike_music_add(musicInfo: LX.Dislike.DislikeMusicInfo[], isRemote: boolean = false) {
    const dislikeInfo = await addDislikeInfo(musicInfo)
    await updateList(dislikeInfo)
    this.emit('dislike_music_add', musicInfo, isRemote)
    this.dislike_changed()
  }

  async dislike_music_clear(isRemote: boolean = false) {
    const dislikeInfo = await clearDislikeInfo()
    await updateList(dislikeInfo)
    this.emit('dislike_music_clear', isRemote)
    this.dislike_changed()
  }
}

type EventMethods = Omit<EventType, keyof Event>

declare class EventType extends DislikeEvent {
  on<K extends keyof EventMethods>(event: K, listener: EventMethods[K]): any
  off<K extends keyof EventMethods>(event: K, listener: EventMethods[K]): any
}

export type DislikeEventTypes = Omit<EventType, keyof Omit<Event, 'on' | 'off'>>
export const createDislikeEventHub = (): DislikeEventTypes => {
  return new DislikeEvent()
}
