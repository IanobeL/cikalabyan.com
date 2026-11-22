// Keyword and static queries: power, breaker count, attack and block legality.
// Since PE2 they live in statics.js (live abilities: statics, cross gear,
// granted and shared abilities); this module keeps the PE1 import path.

export {
  attackTargets, blockersFor, breakCount, canAttackAtAll, canBlock, hasKw, isAttacking, isBlocking, isSick, kwValue,
  mustAttackers, power
} from './statics.js';
