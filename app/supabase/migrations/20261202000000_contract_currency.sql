-- A project's contract value in its own currency. Until now it was rupees
-- only (contract_inr); a project priced in dollars showed nothing. The
-- studio sets both from the admin, pre-filled from the admin project's value.
-- contract_inr stays for the Expo app and is kept in step: the amount when
-- the currency is INR, null otherwise.
alter table public.projects add column if not exists contract_amount numeric;
alter table public.projects add column if not exists contract_currency text not null default 'INR';
update public.projects set contract_amount = contract_inr where contract_amount is null and contract_inr is not null;
