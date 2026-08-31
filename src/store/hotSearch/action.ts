import state, { type Source } from './state'

export default {
  setList(source: Source, list: string[]) {
    const words = [...new Set(list.map((item) => item.trim()).filter(Boolean))]
    return (state.sourceList[source] = words.slice(0, 20))
  },
}
