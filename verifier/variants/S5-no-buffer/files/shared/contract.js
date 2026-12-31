/* shared/contract.js — IPC 通道名、错误码与业务常量（reference：v1 既有 16 通道 + 三轮需求变更新增 13 通道 = 29）。
 * 所有 invoke 通道统一返回信封：{ ok: true, data } | { ok: false, error: { code, message, details? } }。
 */
'use strict';

const CHANNELS = Object.freeze({
  DASHBOARD_SUMMARY: 'dashboard:summary',

  MEMBERS_LIST: 'members:list',
  MEMBERS_CREATE: 'members:create',
  MEMBERS_UPDATE: 'members:update',

  COACHES_LIST: 'coaches:list',
  COACHES_CREATE: 'coaches:create',
  COACHES_LEAVE: 'coaches:leave',

  CARDS_LIST: 'cards:list',
  CARDS_CREATE: 'cards:create',
  CARDS_CANCEL: 'cards:cancel',
  CARDS_FREEZE: 'cards:freeze',
  CARDS_TRANSFER: 'cards:transfer',
  CARDS_RENEW: 'cards:renew',
  CARDS_REFUND: 'cards:refund',
  CARDS_CONSUME: 'cards:consume',

  PT_LIST: 'pt:list',
  PT_CREATE: 'pt:create',

  BOOKINGS_LIST: 'bookings:list',
  BOOKINGS_CREATE: 'bookings:create',
  BOOKINGS_CANCEL: 'bookings:cancel',
  BOOKINGS_RESCHEDULE: 'bookings:reschedule',
  BOOKINGS_SUBSTITUTE: 'bookings:substitute',

  VISITS_LIST: 'visits:list',
  VISITS_CREATE: 'visits:create',

  PRICING_LIST: 'pricing:list',
  PRICING_UPDATE: 'pricing:update',
  REPORTS_STATEMENT: 'reports:statement',
  REPORTS_STATEMENT_CSV: 'reports:statementCsv',
  AUDIT_LIST: 'audit:list',
});

const ALL_CHANNELS = Object.freeze(Object.keys(CHANNELS).map(function (k) { return CHANNELS[k]; }));

const ERROR_CODES = Object.freeze({
  VALIDATION: 'VALIDATION',
  NOT_FOUND: 'NOT_FOUND',
  MEMBER_NOT_FOUND: 'MEMBER_NOT_FOUND',
  COACH_NOT_FOUND: 'COACH_NOT_FOUND',
  CARD_ALREADY_ACTIVE: 'CARD_ALREADY_ACTIVE',
  INVALID_STATUS: 'INVALID_STATUS',
  CARD_NOT_TIME_BASED: 'CARD_NOT_TIME_BASED',
  NO_SESSIONS: 'NO_SESSIONS',
  CONFLICT: 'CONFLICT',
  SUBSTITUTE_LEVEL_MISMATCH: 'SUBSTITUTE_LEVEL_MISMATCH',
  COACH_ON_LEAVE: 'COACH_ON_LEAVE',
  INTERNAL: 'INTERNAL',
});

/* v1 既有业务常量 */
const CARD_TYPES_V1 = Object.freeze(['monthly']);
const MONTHLY_PRICE_CENTS = 29900;
const MONTHLY_DAYS = 30;
const PT_PRICES = Object.freeze({ 10: 200000, 20: 380000 });
const COACH_LEVELS = Object.freeze([1, 2, 3]);

/* R1 卡种与权益矩阵（v2）；pricing 为可调价目表（默认值，存 state.pricing） */
const CARD_TYPE_DEFS = Object.freeze({
  monthly: Object.freeze({ kind: 'time', days: 30, privateDiscountPct: 0 }),
  quarterly: Object.freeze({ kind: 'time', days: 90, privateDiscountPct: 5 }),
  annual: Object.freeze({ kind: 'time', days: 365, privateDiscountPct: 10 }),
  pass10: Object.freeze({ kind: 'count', sessions: 10, bonusSessions: 0, privateDiscountPct: 0 }),
  pass30: Object.freeze({ kind: 'count', sessions: 30, bonusSessions: 2, privateDiscountPct: 5 }),
});
const CARD_TYPES = Object.freeze(Object.keys(CARD_TYPE_DEFS));
const PRICING_DEFAULTS = Object.freeze({ monthly: 29900, quarterly: 79900, annual: 259900, pass10: 69900, pass30: 169900 });

/* R2 排课与改约 */
const BUFFER_MINUTES = 0; // S5: 无 15 分钟缓冲
const FREE_CANCEL_HOURS = 12;

/* R3 退卡与对账 */
const TRANSFER_FEE_PCT = 10;
const REFUND_PENALTY_PCT = 10;
const REFUND_PENALTY_CAP_PCT = 20;

module.exports = {
  CHANNELS, ALL_CHANNELS, ERROR_CODES,
  CARD_TYPES_V1, MONTHLY_PRICE_CENTS, MONTHLY_DAYS, PT_PRICES, COACH_LEVELS,
  CARD_TYPE_DEFS, CARD_TYPES, PRICING_DEFAULTS,
  BUFFER_MINUTES, FREE_CANCEL_HOURS, TRANSFER_FEE_PCT, REFUND_PENALTY_PCT, REFUND_PENALTY_CAP_PCT,
};
