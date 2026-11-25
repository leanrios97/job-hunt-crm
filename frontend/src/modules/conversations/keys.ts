import { createQueryKeys, dependsOn } from '../../shared/api'
import type { ConversationParams } from './api'

/** Conversation reads: the list (each assistant turn moves its conversation to the top) and its filters. */
export const conversationKeys = createQueryKeys<ConversationParams>('assistant-conversations')

// Every turn saves the conversation (its title and last message) in the list.
dependsOn('assistant:turn', [conversationKeys.all])

// A conversation's linked application label.
dependsOn('applications:any', [conversationKeys.all])
