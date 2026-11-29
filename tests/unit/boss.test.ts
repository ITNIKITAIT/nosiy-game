import { describe, expect, test } from 'vitest';
import {
  BOSS_COLLAPSE, BOSS_REINFORCEMENTS, bossSquad, CHIEF_ATTACKS, CHIEF_CHARGE, DIRECTOR,
} from '../../src/config/bosses';
import { HOSTS } from '../../src/config/hosts';
import {
  canPossessBoss, chiefAttack, chiefPhase, damageBoss, nextChargeState, recoverBoss, type BossHealth, type ChargeState,
} from '../../src/logic/boss';

describe('chiefPhase', () => {
  test('межі фаз: 0.67/0.66/0.34/0.33 → 1/2/2/3', () => {
    expect([0.67, 0.66, 0.34, 0.33].map(chiefPhase)).toEqual([1, 2, 2, 3]);
  });

  test('повне і майже нульове здоров\'я', () => {
    expect(chiefPhase(1)).toBe(1);
    expect(chiefPhase(0.01)).toBe(3);
  });

  test('фаза залежить від поточного HP: після лікування повертається назад', () => {
    const max = HOSTS.chief.maxHp;
    expect(chiefPhase(90 / max)).toBe(3);
    expect(chiefPhase(150 / max)).toBe(2);
    expect(chiefPhase(210 / max)).toBe(1);
  });

  test('підвівшись із 30%, Начальник у фазі 3', () => {
    expect(chiefPhase(BOSS_COLLAPSE.recoverFraction)).toBe(3);
  });
});

describe('chiefAttack', () => {
  test('фаза 1 — поточна атака начальника: 3 кулі віялом 30°, 1.0 с', () => {
    expect(chiefAttack(1)).toEqual(HOSTS.chief.attack);
    expect(chiefAttack(1)).toEqual({
      kind: 'shoot', damage: 10, cooldown: 1.0, projectileSpeed: 380, count: 3, spreadDeg: 30,
    });
  });

  test('фаза 2 — 5 куль віялом 50°, 0.9 с', () => {
    expect(chiefAttack(2)).toEqual({
      kind: 'shoot', damage: 10, cooldown: 0.9, projectileSpeed: 380, count: 5, spreadDeg: 50,
    });
  });

  test('фаза 3 стріляє як фаза 2', () => {
    expect(chiefAttack(3)).toEqual(chiefAttack(2));
  });

  test('атаки беруться з конфігу', () => {
    expect(chiefAttack(2)).toEqual(CHIEF_ATTACKS[2]);
  });
});

describe('ривок начальника', () => {
  test('кожні 4 с: попередження 0.6 с, ривок 0.4 с на ×3.5, дотик 20 урону', () => {
    expect(CHIEF_CHARGE).toEqual({ interval: 4, telegraph: 0.6, duration: 0.4, speedMul: 3.5, damage: 20 });
  });
});

describe('nextChargeState', () => {
  const player = { x: 100, y: 50 };
  const step = (
    state: ChargeState | null,
    time: number,
    opts: { phase?: 1 | 2 | 3; stunned?: boolean; hitWall?: boolean } = {},
  ) => nextChargeState(state, time, {
    phase: opts.phase ?? 3, stunned: opts.stunned ?? false, target: player, hitWall: opts.hitWall ?? false,
  });

  test('поза фазою 3 ривка немає', () => {
    expect(step(null, 0, { phase: 2 })).toBeNull();
    expect(step({ kind: 'charge', telegraphAt: 0, to: player, hit: false }, 700, { phase: 1 })).toBeNull();
  });

  test('вхід у фазу 3: чекає 4 с, потім попередження в точку гравця', () => {
    const wait = step(null, 1000);
    expect(wait).toEqual({ kind: 'wait', until: 5000 });
    expect(step(wait, 4999)).toBe(wait);
    expect(step(wait, 5000)).toEqual({ kind: 'telegraph', telegraphAt: 5000, to: player });
  });

  test('точка фіксується на початку попередження', () => {
    const target = { x: 1, y: 2 };
    const telegraph = nextChargeState({ kind: 'wait', until: 0 }, 0, { phase: 3, stunned: false, target, hitWall: false });
    target.x = 999;
    expect(telegraph).toMatchObject({ to: { x: 1, y: 2 } });
  });

  test('попередження 0.6 с, ривок 0.4 с, наступне попередження через 4 с після попереднього', () => {
    const telegraph: ChargeState = { kind: 'telegraph', telegraphAt: 0, to: player };
    expect(step(telegraph, 599)).toBe(telegraph);
    const charge = step(telegraph, 600);
    expect(charge).toEqual({ kind: 'charge', telegraphAt: 0, to: player, hit: false });
    expect(step(charge, 999)).toBe(charge);
    expect(step(charge, 1000)).toEqual({ kind: 'wait', until: 4000 });
  });

  test('оглушення скасовує попередження і ривок і починає очікування заново', () => {
    expect(step({ kind: 'telegraph', telegraphAt: 0, to: player }, 300, { stunned: true }))
      .toEqual({ kind: 'wait', until: 4300 });
    expect(step({ kind: 'charge', telegraphAt: 0, to: player, hit: false }, 800, { stunned: true }))
      .toEqual({ kind: 'wait', until: 4800 });
  });

  test('без цілі попередження не починається', () => {
    const wait: ChargeState = { kind: 'wait', until: 0 };
    expect(nextChargeState(wait, 100, { phase: 3, stunned: false, target: null, hitWall: false })).toBe(wait);
  });

  test('стіна обриває ривок, наступне попередження за розкладом', () => {
    const charge: ChargeState = { kind: 'charge', telegraphAt: 0, to: player, hit: false };
    expect(step(charge, 700, { hitWall: true })).toEqual({ kind: 'wait', until: 4000 });
  });
});

describe('бос без сил', () => {
  const standing = (hp: number): BossHealth => ({ hp, collapsedUntil: null });

  test('урон вище нуля лише знімає HP', () => {
    expect(damageBoss(standing(300), 10, 1000)).toEqual({ hp: 290, collapsedUntil: null });
  });

  test('удар, що довів би HP нижче нуля, лишає 0 і кладе боса на 4 с', () => {
    expect(BOSS_COLLAPSE.collapseSec).toBe(4);
    expect(damageBoss(standing(5), 10, 1000)).toEqual({ hp: 0, collapsedUntil: 5000 });
    expect(damageBoss(standing(10), 10, 1000)).toEqual({ hp: 0, collapsedUntil: 5000 });
  });

  test('без сил урону не отримує і час не подовжується', () => {
    const down: BossHealth = { hp: 0, collapsedUntil: 5000 };
    expect(damageBoss(down, 100, 2000)).toBe(down);
  });

  test('вселитися можна тільки поки бос без сил', () => {
    expect(canPossessBoss(standing(1))).toBe(false);
    expect(canPossessBoss(standing(0.1))).toBe(false);
    expect(canPossessBoss({ hp: 0, collapsedUntil: 5000 })).toBe(true);
  });

  test('до кінця падіння лежить, у кінці підводиться з 30% здоров\'я', () => {
    const down: BossHealth = { hp: 0, collapsedUntil: 5000 };
    expect(recoverBoss(down, 300, 4999)).toBe(down);
    expect(recoverBoss(down, 300, 5000)).toEqual({ hp: 90, collapsedUntil: null });
    expect(recoverBoss(down, 500, 6000)).toEqual({ hp: 150, collapsedUntil: null });
  });

  test('Infinity підводить одразу, а того, хто стоїть, не чіпає', () => {
    expect(recoverBoss({ hp: 0, collapsedUntil: 5000 }, 700, Infinity)).toEqual({ hp: 210, collapsedUntil: null });
    const up = standing(120);
    expect(recoverBoss(up, 300, Infinity)).toBe(up);
  });

  test('підвівшись, знову падає від наступного удару в нуль', () => {
    const up = recoverBoss({ hp: 0, collapsedUntil: 5000 }, 300, 5000);
    expect(damageBoss(up, 1000, 6000)).toEqual({ hp: 0, collapsedUntil: 10_000 });
  });
});

describe('налаштування босів', () => {
  const bosses = Object.values(HOSTS).filter((def) => def.boss);

  test('здоров\'я: Начальник 300, Бронегвардієць 500, ядро Директора 700 і 3 модулі по 150', () => {
    expect([HOSTS.chief.maxHp, HOSTS.warden.maxHp, HOSTS.director.maxHp]).toEqual([300, 500, 700]);
    expect(DIRECTOR.modules).toMatchObject({ count: 3, hp: 150 });
    expect(BOSS_COLLAPSE).toEqual({ collapseSec: 4, recoverFraction: 0.3 });
  });

  test('кожен бос має загін підкріплення', () => {
    expect(bosses.map((def) => def.id).sort()).toEqual(['chief', 'director', 'warden']);
    for (const def of bosses) expect(bossSquad(def.id).length, def.id).toBeGreaterThan(0);
    expect(Object.keys(BOSS_REINFORCEMENTS).sort()).toEqual(bosses.map((def) => def.id).sort());
    expect(DIRECTOR.armouredSquad.length).toBeGreaterThan(0);
  });

  test('загону для не-боса немає — помилка, а не порожній загін', () => {
    expect(() => bossSquad('guard')).toThrow();
  });
});
