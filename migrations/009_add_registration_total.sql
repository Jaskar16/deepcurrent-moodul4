-- The price of a registration is fixed when it is made: participants x the expedition's price, read
-- from the database inside the booking transaction (never from the form).
ALTER TABLE registrations ADD COLUMN total_eur INTEGER NOT NULL DEFAULT 0 CHECK (total_eur >= 0);
