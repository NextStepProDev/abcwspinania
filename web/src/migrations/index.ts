import * as migration_20260923_020025_initial from './20260923_020025_initial';
import * as migration_20260923_155756_media_alt_optional from './20260923_155756_media_alt_optional';
import * as migration_20260923_174523_media_gallery_flag from './20260923_174523_media_gallery_flag';
import * as migration_20260923_213302_gallery_photos_collection from './20260923_213302_gallery_photos_collection';
import * as migration_20260924_133009_home_page_hero_image from './20260924_133009_home_page_hero_image';
import * as migration_20260924_223953_camps_page_intro from './20260924_223953_camps_page_intro';
import * as migration_20261002_090000_publish_existing_content from './20261002_090000_publish_existing_content';
import * as migration_20261005_195005_newsletter_pending_status from './20261005_195005_newsletter_pending_status';
import * as migration_20261005_195006_bookings_accounts_broadcasts from './20261005_195006_bookings_accounts_broadcasts';
import * as migration_20261010_152334_bookings_anonymized_at from './20261010_152334_bookings_anonymized_at';
import * as migration_20261010_182558_messages_general_topics from './20261010_182558_messages_general_topics';
import * as migration_20261012_162239_bookings_email_optional from './20261012_162239_bookings_email_optional';
import * as migration_20261012_181845_broadcasts_copy_unreviewed from './20261012_181845_broadcasts_copy_unreviewed';
import * as migration_20261019_192951_bookings_camp_kind from './20261019_192951_bookings_camp_kind';
import * as migration_20261020_001006_bookings_camp_registration from './20261020_001006_bookings_camp_registration';
import * as migration_20261020_035727_camp_registrations from './20261020_035727_camp_registrations';
import * as migration_20261020_111312_camp_deposit from './20261020_111312_camp_deposit';
import * as migration_20261021_020703_camp_parent_address from './20261021_020703_camp_parent_address';
import * as migration_20261022_000211_camp_contract from './20261022_000211_camp_contract';
import * as migration_20261022_021324_camp_deposit_email from './20261022_021324_camp_deposit_email';
import * as migration_20261022_220341_broadcast_qualification_card from './20261022_220341_broadcast_qualification_card';
import * as migration_20261024_184632_bookings_session_start from './20261024_184632_bookings_session_start';
import * as migration_20261024_185634_bookings_participant from './20261024_185634_bookings_participant';
import * as migration_20261127_011413_broadcasts_upcoming_split from './20261127_011413_broadcasts_upcoming_split';
import * as migration_20261127_230040_hero_photos from './20261127_230040_hero_photos';
import * as migration_20261229_131029_account_email_changed_at from './20261229_131029_account_email_changed_at';
import * as migration_20261229_143110_camp_contracts from './20261229_143110_camp_contracts';
import * as migration_20270101_232734_camp_no_pesel from './20270101_232734_camp_no_pesel';

export const migrations = [
  {
    up: migration_20260923_020025_initial.up,
    down: migration_20260923_020025_initial.down,
    name: '20260923_020025_initial',
  },
  {
    up: migration_20260923_155756_media_alt_optional.up,
    down: migration_20260923_155756_media_alt_optional.down,
    name: '20260923_155756_media_alt_optional',
  },
  {
    up: migration_20260923_174523_media_gallery_flag.up,
    down: migration_20260923_174523_media_gallery_flag.down,
    name: '20260923_174523_media_gallery_flag',
  },
  {
    up: migration_20260923_213302_gallery_photos_collection.up,
    down: migration_20260923_213302_gallery_photos_collection.down,
    name: '20260923_213302_gallery_photos_collection',
  },
  {
    up: migration_20260924_133009_home_page_hero_image.up,
    down: migration_20260924_133009_home_page_hero_image.down,
    name: '20260924_133009_home_page_hero_image',
  },
  {
    up: migration_20260924_223953_camps_page_intro.up,
    down: migration_20260924_223953_camps_page_intro.down,
    name: '20260924_223953_camps_page_intro',
  },
  {
    up: migration_20261002_090000_publish_existing_content.up,
    down: migration_20261002_090000_publish_existing_content.down,
    name: '20261002_090000_publish_existing_content',
  },
  {
    up: migration_20261005_195005_newsletter_pending_status.up,
    down: migration_20261005_195005_newsletter_pending_status.down,
    name: '20261005_195005_newsletter_pending_status',
  },
  {
    up: migration_20261005_195006_bookings_accounts_broadcasts.up,
    down: migration_20261005_195006_bookings_accounts_broadcasts.down,
    name: '20261005_195006_bookings_accounts_broadcasts',
  },
  {
    up: migration_20261010_152334_bookings_anonymized_at.up,
    down: migration_20261010_152334_bookings_anonymized_at.down,
    name: '20261010_152334_bookings_anonymized_at',
  },
  {
    up: migration_20261010_182558_messages_general_topics.up,
    down: migration_20261010_182558_messages_general_topics.down,
    name: '20261010_182558_messages_general_topics',
  },
  {
    up: migration_20261012_162239_bookings_email_optional.up,
    down: migration_20261012_162239_bookings_email_optional.down,
    name: '20261012_162239_bookings_email_optional',
  },
  {
    up: migration_20261012_181845_broadcasts_copy_unreviewed.up,
    down: migration_20261012_181845_broadcasts_copy_unreviewed.down,
    name: '20261012_181845_broadcasts_copy_unreviewed',
  },
  {
    up: migration_20261019_192951_bookings_camp_kind.up,
    down: migration_20261019_192951_bookings_camp_kind.down,
    name: '20261019_192951_bookings_camp_kind',
  },
  {
    up: migration_20261020_001006_bookings_camp_registration.up,
    down: migration_20261020_001006_bookings_camp_registration.down,
    name: '20261020_001006_bookings_camp_registration',
  },
  {
    up: migration_20261020_035727_camp_registrations.up,
    down: migration_20261020_035727_camp_registrations.down,
    name: '20261020_035727_camp_registrations',
  },
  {
    up: migration_20261020_111312_camp_deposit.up,
    down: migration_20261020_111312_camp_deposit.down,
    name: '20261020_111312_camp_deposit',
  },
  {
    up: migration_20261021_020703_camp_parent_address.up,
    down: migration_20261021_020703_camp_parent_address.down,
    name: '20261021_020703_camp_parent_address',
  },
  {
    up: migration_20261022_000211_camp_contract.up,
    down: migration_20261022_000211_camp_contract.down,
    name: '20261022_000211_camp_contract',
  },
  {
    up: migration_20261022_021324_camp_deposit_email.up,
    down: migration_20261022_021324_camp_deposit_email.down,
    name: '20261022_021324_camp_deposit_email',
  },
  {
    up: migration_20261022_220341_broadcast_qualification_card.up,
    down: migration_20261022_220341_broadcast_qualification_card.down,
    name: '20261022_220341_broadcast_qualification_card',
  },
  {
    up: migration_20261024_184632_bookings_session_start.up,
    down: migration_20261024_184632_bookings_session_start.down,
    name: '20261024_184632_bookings_session_start',
  },
  {
    up: migration_20261024_185634_bookings_participant.up,
    down: migration_20261024_185634_bookings_participant.down,
    name: '20261024_185634_bookings_participant',
  },
  {
    up: migration_20261127_011413_broadcasts_upcoming_split.up,
    down: migration_20261127_011413_broadcasts_upcoming_split.down,
    name: '20261127_011413_broadcasts_upcoming_split',
  },
  {
    up: migration_20261127_230040_hero_photos.up,
    down: migration_20261127_230040_hero_photos.down,
    name: '20261127_230040_hero_photos',
  },
  {
    up: migration_20261229_131029_account_email_changed_at.up,
    down: migration_20261229_131029_account_email_changed_at.down,
    name: '20261229_131029_account_email_changed_at',
  },
  {
    up: migration_20261229_143110_camp_contracts.up,
    down: migration_20261229_143110_camp_contracts.down,
    name: '20261229_143110_camp_contracts',
  },
  {
    up: migration_20270101_232734_camp_no_pesel.up,
    down: migration_20270101_232734_camp_no_pesel.down,
    name: '20270101_232734_camp_no_pesel'
  },
];
