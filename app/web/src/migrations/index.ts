import * as migration_20261014_080548_initial from './20261014_080548_initial';
import * as migration_20261014_185202_claims_governance from './20261014_185202_claims_governance';
import * as migration_20261014_225104_wave4_cms_hardening from './20261014_225104_wave4_cms_hardening';
import * as migration_20261014_230507_north_star_setting from './20261014_230507_north_star_setting';
import * as migration_20261015_000822_crm_lookup_indexes from './20261015_000822_crm_lookup_indexes';
import * as migration_20261016_111606_review_notes from './20261016_111606_review_notes';
import * as migration_20261104_135512_final_release_content from './20261104_135512_final_release_content';
import * as migration_20261115_114957_media_blob_storage from './20261115_114957_media_blob_storage';
import * as migration_20261129_103215_r5_store from './20261129_103215_r5_store';
import * as migration_20261129_161700_r6_customer from './20261129_161700_r6_customer';
import * as migration_20261130_120000_r8_routine_steps from './20261130_120000_r8_routine_steps';
import * as migration_20261207_120000_r10_b2b_prices from './20261207_120000_r10_b2b_prices';

export const migrations = [
  {
    up: migration_20261014_080548_initial.up,
    down: migration_20261014_080548_initial.down,
    name: '20261014_080548_initial',
  },
  {
    up: migration_20261014_185202_claims_governance.up,
    down: migration_20261014_185202_claims_governance.down,
    name: '20261014_185202_claims_governance',
  },
  {
    up: migration_20261014_225104_wave4_cms_hardening.up,
    down: migration_20261014_225104_wave4_cms_hardening.down,
    name: '20261014_225104_wave4_cms_hardening',
  },
  {
    up: migration_20261014_230507_north_star_setting.up,
    down: migration_20261014_230507_north_star_setting.down,
    name: '20261014_230507_north_star_setting',
  },
  {
    up: migration_20261015_000822_crm_lookup_indexes.up,
    down: migration_20261015_000822_crm_lookup_indexes.down,
    name: '20261015_000822_crm_lookup_indexes',
  },
  {
    up: migration_20261016_111606_review_notes.up,
    down: migration_20261016_111606_review_notes.down,
    name: '20261016_111606_review_notes',
  },
  {
    up: migration_20261104_135512_final_release_content.up,
    down: migration_20261104_135512_final_release_content.down,
    name: '20261104_135512_final_release_content',
  },
  {
    up: migration_20261115_114957_media_blob_storage.up,
    down: migration_20261115_114957_media_blob_storage.down,
    name: '20261115_114957_media_blob_storage',
  },
  {
    up: migration_20261129_103215_r5_store.up,
    down: migration_20261129_103215_r5_store.down,
    name: '20261129_103215_r5_store',
  },
  {
    up: migration_20261129_161700_r6_customer.up,
    down: migration_20261129_161700_r6_customer.down,
    name: '20261129_161700_r6_customer',
  },
  {
    up: migration_20261130_120000_r8_routine_steps.up,
    down: migration_20261130_120000_r8_routine_steps.down,
    name: '20261130_120000_r8_routine_steps',
  },
  {
    up: migration_20261207_120000_r10_b2b_prices.up,
    down: migration_20261207_120000_r10_b2b_prices.down,
    name: '20261207_120000_r10_b2b_prices'
  },
];
