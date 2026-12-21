/** Studio F — Protocol Simulator: key-exchange, secure-messaging, security-games, tls, side-channel, code-review, document-exchange. */
import { KEY_EXCHANGE } from './protocolsExchange.jsx'
import { SECURE_PROTOCOLS } from './protocolsSecure.jsx'
import { PROTOCOL_REVIEW } from './protocolsReview.jsx'

export const TOOLS = { ...KEY_EXCHANGE, ...SECURE_PROTOCOLS, ...PROTOCOL_REVIEW }
