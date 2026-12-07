import type messages from '@/messages/en.json'

/** What a card preview needs of a locale's messages. */
export type CardMessages = Pick<typeof messages, 'Trail' | 'Cards'>
