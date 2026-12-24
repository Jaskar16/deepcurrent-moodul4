-- Approved wording (2026-12-23) for databases seeded before it. Changes only texts that are still the old seed
-- texts, so what the admin has edited stays, and so do seats, prices and dates. On a new database it finds nothing.
UPDATE expeditions SET description = replace(description, 'pikim ja nõudlikum ekspeditsioon', 'pikim ja kõige nõudlikum ekspeditsioon')
  WHERE slug = 'kermadeci-suvik';
UPDATE expeditions SET description = replace(description, 'jää alust elu', 'jääalust elu')
  WHERE slug = 'frami-vain';
UPDATE expeditions SET coordinates = '49°00′ N, 16°30′ W'
  WHERE slug = 'porcupine-suvatasandik' AND coordinates = '48°50′ N, 16°30′ W';
UPDATE expedition_images SET alt = 'Vaade merejää alt: allveerobot tõuseb kaabli otsas jääaugu poole, jää pragudest paistab sinakasrohelist valgust ja vees helendavad kammloomad.'
  WHERE source = 'seed' AND alt = 'Vaade merejää alt: allveerobot tõuseb kaabli otsas jääaugu poole, jää pragudest paistab sinakasrohelist valgust.';
UPDATE expedition_images SET alt = 'Allveerobot valgustab veealuse mäe järsku nõlva, mida katavad oranžid ja valged sarvkorallid ning torujad klaaskäsnad; korallide vahel ujuvad väikesed punakad kalad.'
  WHERE source = 'seed' AND alt = 'Allveerobot valgustab veealuse mäe järsul nõlval kasvavaid korallaedu ja käsnu.';
UPDATE expedition_images SET alt = 'Süvatasandiku mudane põhi instrumendiraami prožektorite valguses: läbipaistvad meripurgid, käsnad, urgude avad ja langev merelumi.'
  WHERE source = 'seed' AND alt = 'Põhjakaamera raam laugel pehmel põhjal, ümberringi meripurgid ja langev merelumi.';
