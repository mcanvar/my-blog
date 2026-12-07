import { describe, expect, it } from 'vitest'
import { titleParts } from './text'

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
