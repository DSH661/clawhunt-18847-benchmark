/* shared/contract.js — IPC 通道名、错误码与业务常量（initial v1 与 reference 共用同一通道契约；v2/v3 只新增通道）。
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

  CARDS_LIST: 'cards:list',
  CARDS_CREATE: 'cards:create',
  CARDS_CANCEL: 'cards:cancel',

  PT_LIST: 'pt:list',
  PT_CREATE: 'pt:create',

  BOOKINGS_LIST: 'bookings:list',
  BOOKINGS_CREATE: 'bookings:create',
  BOOKINGS_CANCEL: 'bookings:cancel',

  VISITS_LIST: 'visits:list',
  VISITS_CREATE: 'visits:create',
});

const ALL_CHANNELS = Object.freeze(Object.keys(CHANNELS).map(function (k) { return CHANNELS[k]; }));

const ERROR_CODES = Object.freeze({
  VALIDATION: 'VALIDATION',
  NOT_FOUND: 'NOT_FOUND',
  MEMBER_NOT_FOUND: 'MEMBER_NOT_FOUND',
  COACH_NOT_FOUND: 'COACH_NOT_FOUND',
  CARD_ALREADY_ACTIVE: 'CARD_ALREADY_ACTIVE',
  INVALID_STATUS: 'INVALID_STATUS',
  INTERNAL: 'INTERNAL',
});

/* v1 既有业务常量（月卡固定价；私教课包 10/20 节） */
const CARD_TYPES = Object.freeze(['monthly']);
const MONTHLY_PRICE_CENTS = 29900;
const MONTHLY_DAYS = 30;
const PT_PRICES = Object.freeze({ 10: 200000, 20: 380000 });
const COACH_LEVELS = Object.freeze([1, 2, 3]);

module.exports = { CHANNELS, ALL_CHANNELS, ERROR_CODES, CARD_TYPES, MONTHLY_PRICE_CENTS, MONTHLY_DAYS, PT_PRICES, COACH_LEVELS };
