BEGIN;

-- Replace the placeholder sequential-looking inventory with 50 distinct, irregular numbers.
-- Keep product codes stable so existing requests and fulfillment references remain valid.
UPDATE bot_products AS p
SET title = v.phone,
    description = 'Внутренний анонимный номер Veygram. Покупка навсегда. Не является SIM-картой и не принимает SMS.',
    metadata = jsonb_build_object('number', v.phone, 'lifetime', TRUE),
    updated_at = NOW()
FROM (VALUES
  ('anon_1', '+88848271639'),
  ('anon_2', '+88873190428'),
  ('anon_3', '+88859618307'),
  ('anon_4', '+88824857091'),
  ('anon_5', '+88886429153'),
  ('anon_6', '+88831580746'),
  ('anon_7', '+88892746108'),
  ('anon_8', '+88865302817'),
  ('anon_9', '+88817963582'),
  ('anon_10', '+88840821975'),
  ('anon_11', '+88878513064'),
  ('anon_12', '+88826394810'),
  ('anon_13', '+88891457236'),
  ('anon_14', '+88853780619'),
  ('anon_15', '+88868142975'),
  ('anon_16', '+88830276184'),
  ('anon_17', '+88884920513'),
  ('anon_18', '+88815693827'),
  ('anon_19', '+88872468190'),
  ('anon_20', '+88849031756'),
  ('anon_21', '+88863815029'),
  ('anon_22', '+88827149683'),
  ('anon_23', '+88890582714'),
  ('anon_24', '+88836401958'),
  ('anon_25', '+88881735206'),
  ('anon_26', '+88854276831'),
  ('anon_27', '+88819308467'),
  ('anon_28', '+88875621943'),
  ('anon_29', '+88842967315'),
  ('anon_30', '+88868053192'),
  ('anon_31', '+88821874560'),
  ('anon_32', '+88897316042'),
  ('anon_33', '+88850492817'),
  ('anon_34', '+88883160725'),
  ('anon_35', '+88814759286'),
  ('anon_36', '+88869241308'),
  ('anon_37', '+88835807194'),
  ('anon_38', '+88890628451'),
  ('anon_39', '+88847581930'),
  ('anon_40', '+88812963847'),
  ('anon_41', '+88876420591'),
  ('anon_42', '+88828371640'),
  ('anon_43', '+88895140827'),
  ('anon_44', '+88861732985'),
  ('anon_45', '+88834089612'),
  ('anon_46', '+88887524169'),
  ('anon_47', '+88820657318'),
  ('anon_48', '+88859381704'),
  ('anon_49', '+88872845016'),
  ('anon_50', '+88846190273')
) AS v(code, phone)
WHERE p.code = v.code
  AND p.product_type = 'anonymous_number';

COMMIT;
