import { describe, expect, it } from 'vitest'
import { durationParts, formatDuration, titleParts } from './text'

const tags = (title: string) =>
  titleParts(title)
    .filter((part) => part.hashtag)
    .map((part) => part.text)

describe('titleParts', () => {
  it('splits hashtags out of the title, in order', () => {
    expect(titleParts('30 seconds above a sea of clouds #hiking #kaçkar')).toEqual([
      { text: '30 seconds above a sea of clouds ', hashtag: false },
      { text: '#hiking', hashtag: true },
      { text: ' ', hashtag: false },
      { text: '#kaçkar', hashtag: true },
    ])
  })

  it('keeps a title without hashtags whole', () => {
    expect(titleParts('Odun sobasında çay demlerken 45 saniye')).toEqual([
      { text: 'Odun sobasında çay demlerken 45 saniye', hashtag: false },
    ])
  })

  it('returns nothing for an empty title', () => {
    expect(titleParts('')).toEqual([])
  })

  it('reads Unicode letters, also when decomposed', () => {
    expect(tags('Bulut denizi #yürüyüş')).toEqual(['#yürüyüş'])
    expect(tags('Bulut denizi #yürüyüş'.normalize('NFD'))).toEqual(['#yürüyüş'.normalize('NFD')])
    expect(tags('#İstanbul #ağaç #東京 #Ελλάδα')).toEqual([
      '#İstanbul',
      '#ağaç',
      '#東京',
      '#Ελλάδα',
    ])
  })

  it('ends a hashtag at punctuation and space', () => {
    expect(titleParts('Sis! #yürüyüş, sonra #çay.')).toEqual([
      { text: 'Sis! ', hashtag: false },
      { text: '#yürüyüş', hashtag: true },
      { text: ', sonra ', hashtag: false },
      { text: '#çay', hashtag: true },
      { text: '.', hashtag: false },
    ])
  })

  it('takes digits and underscores inside a hashtag', () => {
    expect(tags('#hiking2026 #kaçkar_dağları #2026hike')).toEqual([
      '#hiking2026',
      '#kaçkar_dağları',
      '#2026hike',
    ])
  })

  it('ignores a # that is not a hashtag', () => {
    expect(tags('C# tips, #1 trail, # alone, issue#12, a#b, ##')).toEqual([])
    expect(tags('#2026')).toEqual([])
  })

  it('always joins back to the title', () => {
    for (const title of ['#a #b c', '  #x  ', 'no tags', 'x#y #z!', '#ç#ö']) {
      expect(
        titleParts(title)
          .map((part) => part.text)
          .join('')
      ).toBe(title)
    }
  })
})

describe('formatDuration', () => {
  it('writes a length as YouTube’s badge does', () => {
    expect(formatDuration(0)).toBe('0:00')
    expect(formatDuration(45)).toBe('0:45')
    expect(formatDuration(65)).toBe('1:05')
    expect(formatDuration(902)).toBe('15:02')
    expect(formatDuration(3723)).toBe('1:02:03')
    expect(formatDuration(43_199)).toBe('11:59:59')
  })
})

describe('durationParts', () => {
  it('names the hours, minutes and seconds that are not zero', () => {
    expect(durationParts(45)).toEqual([{ unit: 'seconds', count: 45 }])
    expect(durationParts(900)).toEqual([{ unit: 'minutes', count: 15 }])
    expect(durationParts(3723)).toEqual([
      { unit: 'hours', count: 1 },
      { unit: 'minutes', count: 2 },
      { unit: 'seconds', count: 3 },
    ])
  })
})
