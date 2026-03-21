export const BOT_REPLY_TEMPLATE_KEYS = [
  'greeting',
  'ask_amount',
  'invalid_amount',
  'confirm_help',
  'ask_qr',
  'expired',
  'waiting_qr_text_only',
  'invalid_qr',
  'transfer_number',
  'ask_transfer_id',
  'invalid_transfer_id',
  'transfer_id_received',
  'waiting_transfer_id_text_only',
  'handoff_notice',
  'unexpected_image',
  'final_success',
  'final_failed',
] as const;

export type SupportedLanguage = 'FR' | 'MG' | 'EN';
export type BotReplyTemplateKey = (typeof BOT_REPLY_TEMPLATE_KEYS)[number];

export function isBotReplyTemplateKey(
  value: unknown,
): value is BotReplyTemplateKey {
  return (
    typeof value === 'string' &&
    BOT_REPLY_TEMPLATE_KEYS.includes(value as BotReplyTemplateKey)
  );
}

export function defaultReplyTemplate(
  language: SupportedLanguage,
  key: BotReplyTemplateKey,
): string {
  const messages: Record<
    SupportedLanguage,
    Record<BotReplyTemplateKey, string>
  > = {
    EN: {
      greeting: 'Hello 👋 Tap the button below to ask for today’s rate.',
      ask_amount:
        'How much do you want to receive in Yuan? You can tap a button or type any amount.',
      invalid_amount: 'Please send a valid CNY amount.',
      confirm_help: 'Please reply YES to continue or NO to cancel.',
      ask_qr: 'Please send a valid Alipay or WeChat Pay QR code image.',
      expired: 'Your quote has expired. Please send a new amount in Ariary.',
      waiting_qr_text_only: 'Please upload a QR code image, not text.',
      invalid_qr:
        'I could not read that image. Please send a clear Alipay or WeChat Pay QR code.',
      transfer_number:
        'QR received ✅\nPlease transfer the funds to this Mobile Money number: {{mobileMoneyNumber}}',
      ask_transfer_id:
        'After payment, please send your Mobile Money transfer ID here.',
      invalid_transfer_id:
        'Please send a valid transfer ID using letters/numbers only.',
      transfer_id_received: 'Transfer ID received ✅.',
      waiting_transfer_id_text_only:
        'Please send your transfer ID as text (not an image).',
      handoff_notice:
        'We are currently sending your payment. Please be patient.',
      unexpected_image:
        'Image received. Please follow the current step or send START to restart.',
      final_success:
        '✅ Payment completed successfully.{{transferIdLine}}\nThank you for using MadaPay.',
      final_failed:
        '❌ Your transaction could not be completed.{{failureReasonLine}}\nPlease contact support or send START to retry.',
    },
    FR: {
      greeting:
        'Bonjour 👋 Appuyez sur le bouton ci-dessous pour demander le taux du jour.',
      ask_amount:
        'Combien voulez-vous recevoir en Yuan? Vous pouvez appuyer sur un bouton ou saisir un montant.',
      invalid_amount: 'Veuillez envoyer un montant CNY valide.',
      confirm_help: 'Répondez OUI pour continuer ou NON pour annuler.',
      ask_qr:
        'Veuillez envoyer une image valide du QR code Alipay ou WeChat Pay.',
      expired:
        'Votre devis a expiré. Veuillez envoyer un nouveau montant en Ariary.',
      waiting_qr_text_only:
        'Veuillez envoyer une image du QR code, pas un texte.',
      invalid_qr:
        'Je ne peux pas lire cette image. Veuillez envoyer un QR code Alipay ou WeChat Pay clair.',
      transfer_number:
        'QR reçu ✅\nVeuillez transférer les fonds vers ce numéro Mobile Money : {{mobileMoneyNumber}}',
      ask_transfer_id:
        'Après le paiement, veuillez envoyer votre transfert ID Mobile Money ici.',
      invalid_transfer_id:
        'Veuillez envoyer un ID de transfert valide avec lettres/chiffres uniquement.',
      transfer_id_received: 'ID de transfert reçu ✅. Merci Beaucoup! ',
      waiting_transfer_id_text_only:
        'Veuillez envoyer votre ID de transfert en texte (pas une image).',
      handoff_notice:
        'Nous envoyons actuellement votre paiement. Merci de patienter.',
      unexpected_image:
        "Image reçue. Veuillez suivre l'étape en cours ou envoyer START pour recommencer.",
      final_success:
        "✅ Paiement effectué avec succès.{{transferIdLine}}\nMerci d'avoir utilisé MadaPay.",
      final_failed:
        "❌ Votre transaction n'a pas pu être finalisée.{{failureReasonLine}}\nVeuillez contacter le support ou envoyer START pour réessayer.",
    },
    MG: {
      greeting:
        'Salama 👋 Tsindrio ny bokotra eto ambany raha hangataka ny tahan’ny androany.',
      ask_amount:
        'Ohatrinona ny Yuan tianao horaisina? Afaka misafidy bokotra ianao na manoratra vola hafa.',
      invalid_amount: 'Alefaso azafady ny vola CNY marina.',
      confirm_help: 'Valio ENY raha hanohy na TSIA raha hanafoana.',
      ask_qr: 'Alefaso azafady ny sary QR code Alipay na WeChat Pay marina.',
      expired: 'Lany daty ny kajinao. Alefaso vola vaovao amin’ny Ariary.',
      waiting_qr_text_only: 'Alefaso sary QR code fa tsy soratra.',
      invalid_qr:
        'Tsy voavaky ilay sary. Alefaso azafady QR code Alipay na WeChat Pay mazava.',
      transfer_number:
        "Voaray ny QR ✅\nAlefaso amin'ity laharana Mobile Money ity ny vola: {{mobileMoneyNumber}}",
      ask_transfer_id:
        'Rehefa avy mandoa dia alefaso eto ny transfert ID Mobile Money.',
      invalid_transfer_id: 'Alefaso azafady transfert ID marina.',
      transfer_id_received: 'Voaray ny ID transfert ✅. Misaotra betsaka! ',
      waiting_transfer_id_text_only:
        "Alefaso amin'ny soratra ny ID transfert (fa tsy sary).",
      handoff_notice:
        'Eo ampikarakarana ny fandoavana anao izay. Mba miandrasa kely azafady.',
      unexpected_image:
        'Voaray ny sary. Araho azafady ny dingana ankehitriny na alefaso START hanombohana indray.',
      final_success:
        '✅ Vita soa aman-tsara ny fandoavana.{{transferIdLine}}\nMisaotra nampiasa MadaPay.',
      final_failed:
        "❌ Tsy tafavita ny transaction-nao.{{failureReasonLine}}\nMifandraisa amin'ny support na alefaso START raha hamerina.",
    },
  };

  return messages[language][key];
}
