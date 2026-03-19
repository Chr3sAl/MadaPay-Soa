import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../db/prisma.service';
import { QuotesService } from '../quotes/quotes.service';

type SupportedLanguage = 'FR' | 'MG' | 'EN';

@Injectable()
export class MessengerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly quotesService: QuotesService,
  ) {}

  verifyWebhook(mode: string, token: string, challenge: string) {
    const verifyToken = process.env.META_VERIFY_TOKEN || 'madapay_verify';

    if (mode === 'subscribe' && token === verifyToken) {
      return challenge;
    }

    throw new UnauthorizedException('Invalid verify token');
  }

  async handleWebhook(body: any) {
    if (body.object !== 'page') {
      return { status: 'IGNORED' };
    }

    for (const entry of body.entry || []) {
      for (const event of entry.messaging || []) {
        const senderId = event.sender?.id;
        const text = event.message?.text?.trim();
        const quickReplyPayload = event.message?.quick_reply?.payload?.trim();
        const attachments = event.message?.attachments || [];

        if (!senderId) continue;
        if (text || quickReplyPayload) {
          await this.handleIncomingText(senderId, quickReplyPayload || text);
          continue;
        }

        if (attachments.length > 0) {
          await this.handleIncomingAttachments(senderId, attachments);
        }
      }
    }

    return { status: 'EVENT_RECEIVED' };
  }

  private async handleIncomingText(senderId: string, text: string) {
    const normalized = text.trim().toUpperCase();

    let session = await this.prisma.messengerSession.findUnique({
      where: { messengerPsid: senderId },
    });

    if (!session) {
      await this.prisma.messengerSession.create({
        data: {
          messengerPsid: senderId,
          step: 'CHOOSE_LANGUAGE',
        },
      });

      await this.sendLanguagePrompt(senderId);
      return;
    }

    if (this.isExpired(session.expiresAt)) {
      await this.prisma.messengerSession.update({
        where: { messengerPsid: senderId },
        data: {
          step: 'ENTER_AMOUNT',
          amountMga: null,
          feeAmountMga: null,
          cnyAmount: null,
          quoteRate: null,
          expiresAt: null,
        },
      });

      await this.sendLocalizedMessage(
        senderId,
        (session.language as SupportedLanguage) || 'EN',
        'expired',
      );
      return;
    }

    const resetValues = ['START', 'RESET', 'RESTART'];
    if (resetValues.includes(normalized)) {
      await this.resetSession(senderId);
      await this.sendLanguagePrompt(senderId);
      return;
    }

    const greetingValues = [
      'HI',
      'HELLO',
      'HEY',
      'BONJOUR',
      'SALUT',
      'MANAO AHOANA',
    ];
    if (
      greetingValues.includes(normalized) &&
      (!session.language || session.step === 'CHOOSE_LANGUAGE')
    ) {
      await this.sendLanguagePrompt(senderId);
      return;
    }

    switch (session.step) {
      case 'CHOOSE_LANGUAGE':
        await this.handleLanguageSelection(senderId, normalized, session);
        return;

      case 'ENTER_AMOUNT':
        await this.handleAmountInput(senderId, text, session);
        return;

      case 'CONFIRM_QUOTE':
        await this.handleQuoteConfirmation(senderId, normalized, session);
        return;

      case 'WAITING_FOR_QR':
        await this.sendLocalizedMessage(
          senderId,
          (session.language as SupportedLanguage) || 'EN',
          'waiting_qr_text_only',
        );
        return;

      case 'HANDOFF_TO_AGENT':
        if (session.expiresAt) {
          await this.handleTransferIdInput(senderId, text, session);
          return;
        }

        await this.sendLocalizedMessage(
          senderId,
          (session.language as SupportedLanguage) || 'EN',
          'handoff_notice',
        );
        return;

      default:
        await this.sendLanguagePrompt(senderId);
    }
  }

  async resolveAgentWorkflow(input: {
    transactionId: string;
    transferIdVerified: boolean;
    amountVerified: boolean;
    payoutSent: boolean;
    result: 'SUCCESS' | 'FAILED';
    failureReason?: string;
  }) {
    const {
      transactionId,
      transferIdVerified,
      amountVerified,
      payoutSent,
      result,
      failureReason,
    } = input;

    if (!transactionId) {
      throw new BadRequestException('transactionId is required');
    }

    const checksPassed = transferIdVerified && amountVerified && payoutSent;

    if (result === 'SUCCESS' && !checksPassed) {
      throw new BadRequestException(
        'Cannot mark SUCCESS unless transferIdVerified, amountVerified and payoutSent are true',
      );
    }

    const transaction = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: { customer: true },
    });

    if (!transaction) {
      throw new NotFoundException('Transaction not found');
    }

    const finalized = await this.prisma.transaction.update({
      where: { id: transactionId },
      data: {
        status: result,
        completedAt: new Date(),
        failureReason:
          result === 'FAILED'
            ? failureReason || 'Failed by agent review'
            : null,
      },
    });

    const psid = transaction.customer?.messengerPsid;
    if (psid) {
      const language = await this.getCustomerLanguage(psid);
      await this.sendFinalStatusMessage(
        psid,
        language,
        result,
        finalized.transferId || undefined,
        finalized.failureReason || undefined,
      );
    }

    return {
      status: 'UPDATED',
      transactionId: finalized.id,
      result: finalized.status,
      checklist: {
        transferIdVerified,
        amountVerified,
        payoutSent,
      },
      customerNotified: Boolean(psid),
    };
  }
  private async handleLanguageSelection(
    senderId: string,
    normalized: string,
    session: any,
  ) {
    let language: SupportedLanguage | null = null;

    if (
      normalized === 'FR' ||
      normalized === 'FRANCAIS' ||
      normalized === 'FRANÇAIS'
    ) {
      language = 'FR';
    } else if (normalized === 'MG' || normalized === 'MALAGASY') {
      language = 'MG';
    } else if (normalized === 'EN' || normalized === 'ENGLISH') {
      language = 'EN';
    }

    if (!language) {
      await this.sendLanguagePrompt(senderId);
      return;
    }

    await this.prisma.messengerSession.update({
      where: { messengerPsid: senderId },
      data: {
        language,
        step: 'ENTER_AMOUNT',
      },
    });

    await this.sendLocalizedMessage(senderId, language, 'greeting');
  }

  private async handleAmountInput(
    senderId: string,
    text: string,
    session: any,
  ) {
    const language = (session.language as SupportedLanguage) || 'EN';
    const normalized = text.trim().toUpperCase();

    if (['RATE', 'ASK_RATE', 'GET_RATE', 'TAUX', 'TAHA'].includes(normalized)) {
      await this.sendCurrentRateMessage(senderId, language);
      await this.sendLocalizedMessage(senderId, language, 'ask_amount');
      return;
    }

    const amount = Number(text.replace(/[^0-9.]/g, ''));

    if (!amount || Number.isNaN(amount)) {
      await this.sendLocalizedMessage(senderId, language, 'invalid_amount');
      return;
    }

    const quote = await this.quotesService.createQuote({
      mode: 'CNY_TARGET_EXACT',
      amount,
    });
    const roundedTargetCny = Math.ceil(quote.destinationAmountCny);
    const roundedMgaPerCny = Math.round(1 / quote.appliedRate);
    const roundedExchangeableMga = roundedTargetCny * roundedMgaPerCny;
    const roundedFeeMga = Math.ceil(quote.feeAmountMga);
    const totalToPayMga = roundedExchangeableMga + roundedFeeMga;

    const expiresAt = new Date(Date.now() + 20 * 60 * 1000);

    await this.prisma.messengerSession.update({
      where: { messengerPsid: senderId },
      data: {
        step: 'CONFIRM_QUOTE',
        amountMga: totalToPayMga,
        feeAmountMga: roundedFeeMga,
        cnyAmount: roundedTargetCny,
        quoteRate: quote.appliedRate,
        expiresAt,
      },
    });

    await this.sendQuoteMessage(senderId, language, {
      ...quote,
      destinationAmountCny: roundedTargetCny,
      exchangeableMga: roundedExchangeableMga,
      feeAmountMga: roundedFeeMga,
      totalToPayMga,
    });
  }

  private async handleQuoteConfirmation(
    senderId: string,
    normalized: string,
    session: any,
  ) {
    const language = (session.language as SupportedLanguage) || 'EN';

    const yesValues = ['YES', 'OUI', 'ENY', 'Y'];
    const noValues = ['NO', 'NON', 'TSIA', 'N'];

    if (yesValues.includes(normalized)) {
      await this.prisma.messengerSession.update({
        where: { messengerPsid: senderId },
        data: {
          step: 'WAITING_FOR_QR',
        },
      });

      await this.createOrUpdateAwaitingQrTransaction(senderId, session);
      await this.sendLocalizedMessage(senderId, language, 'ask_qr');
      return;
    }

    if (noValues.includes(normalized)) {
      await this.prisma.messengerSession.update({
        where: { messengerPsid: senderId },
        data: {
          step: 'ENTER_AMOUNT',
          amountMga: null,
          feeAmountMga: null,
          cnyAmount: null,
          quoteRate: null,
          expiresAt: null,
        },
      });

      await this.sendLocalizedMessage(senderId, language, 'ask_amount');
      return;
    }

    await this.sendLocalizedMessage(senderId, language, 'confirm_help');
  }

  private async handleIncomingAttachments(
    senderId: string,
    attachments: any[],
  ) {
    const session = await this.prisma.messengerSession.findUnique({
      where: { messengerPsid: senderId },
    });

    if (!session) {
      await this.sendLanguagePrompt(senderId);
      return;
    }

    const language = (session.language as SupportedLanguage) || 'EN';
    const imageAttachment = attachments.find(
      (attachment) => attachment?.type === 'image' && attachment?.payload?.url,
    );

    if (session.step === 'HANDOFF_TO_AGENT' && session.expiresAt) {
      await this.sendLocalizedMessage(
        senderId,
        language,
        'waiting_transfer_id_text_only',
      );
      return;
    }

    if (session.step !== 'WAITING_FOR_QR') {
      await this.sendLocalizedMessage(senderId, language, 'unexpected_image');
      return;
    }

    if (!imageAttachment) {
      await this.sendLocalizedMessage(senderId, language, 'invalid_qr');
      return;
    }

    const expiresAt = new Date(Date.now() + 20 * 60 * 1000);

    await this.prisma.messengerSession.update({
      where: { messengerPsid: senderId },
      data: {
        qrImageUrl: imageAttachment.payload.url,
        step: 'HANDOFF_TO_AGENT',
        expiresAt,
      },
    });

    await this.markTransactionAwaitingTransferId(
      senderId,
      imageAttachment.payload.url,
    );

    await this.sendLocalizedMessage(senderId, language, 'transfer_number');
    await this.sendLocalizedMessage(senderId, language, 'ask_transfer_id');
  }

  private async handleTransferIdInput(
    senderId: string,
    text: string,
    session: any,
  ) {
    const language = (session.language as SupportedLanguage) || 'EN';
    const transferId = text.trim().replace(/\s+/g, '').toUpperCase();

    if (!/^[A-Z0-9-]{4,}$/.test(transferId)) {
      await this.sendLocalizedMessage(
        senderId,
        language,
        'invalid_transfer_id',
      );
      return;
    }

    await this.prisma.messengerSession.update({
      where: { messengerPsid: senderId },
      data: {
        expiresAt: null,
      },
    });

    await this.markTransactionReadyForHandoff(senderId, transferId);

    await this.sendLocalizedMessage(senderId, language, 'transfer_id_received');
    await this.sendLocalizedMessage(senderId, language, 'handoff_notice');
    await this.handoffToHumanAgent(senderId, transferId);
  }

  private async createOrUpdateAwaitingQrTransaction(
    senderId: string,
    session: any,
  ) {
    const customer = await this.ensureCustomer(senderId);

    const inputAmount = Number(session.amountMga || 0);
    const feeAmount = Number(session.feeAmountMga || 0);
    const destinationAmount = Number(session.cnyAmount || 0);
    const appliedRate = Number(session.quoteRate || 0);
    const exchangeableMga = Number((inputAmount - feeAmount).toFixed(2));

    const existing = await this.prisma.transaction.findFirst({
      where: {
        customerId: customer.id,
        status: {
          in: ['QUOTE_CONFIRMED', 'WAITING_FOR_QR', 'AWAITING_TRANSFER_ID'],
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (existing) {
      await this.prisma.transaction.update({
        where: { id: existing.id },
        data: {
          status: 'WAITING_FOR_QR',
          confirmedAt: new Date(),
          expiresAt: session.expiresAt || null,
          inputAmount,
          exchangeableMga,
          feeAmountMga: feeAmount,
          totalToPayMga: inputAmount,
          destinationAmountCny: destinationAmount,
          appliedRate,
        },
      });
      return;
    }

    await this.prisma.transaction.create({
      data: {
        customerId: customer.id,
        quoteMode: 'CNY_TARGET_EXACT',
        inputAmount,
        inputCurrency: 'MGA',
        exchangeableMga,
        feeAmountMga: feeAmount,
        totalToPayMga: inputAmount,
        destinationAmountCny: destinationAmount,
        appliedRate,
        status: 'WAITING_FOR_QR',
        confirmedAt: new Date(),
        expiresAt: session.expiresAt || null,
      },
    });
  }

  private async markTransactionAwaitingTransferId(
    senderId: string,
    qrImageUrl: string,
  ) {
    const customer = await this.ensureCustomer(senderId);

    const transaction = await this.prisma.transaction.findFirst({
      where: {
        customerId: customer.id,
        status: {
          in: ['WAITING_FOR_QR', 'QUOTE_CONFIRMED'],
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!transaction) return;

    await this.prisma.transaction.update({
      where: { id: transaction.id },
      data: {
        status: 'AWAITING_TRANSFER_ID',
        qrImagePath: qrImageUrl,
      },
    });
  }

  private async markTransactionReadyForHandoff(
    senderId: string,
    transferId: string,
  ) {
    const customer = await this.ensureCustomer(senderId);

    const transaction = await this.prisma.transaction.findFirst({
      where: {
        customerId: customer.id,
        status: {
          in: ['AWAITING_TRANSFER_ID', 'WAITING_FOR_QR'],
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!transaction) return;

    await this.prisma.transaction.update({
      where: { id: transaction.id },
      data: {
        transferId,
        status: 'READY_FOR_HANDOFF',
        handedOffAt: new Date(),
      },
    });
  }

  private async ensureCustomer(senderId: string) {
    const existingCustomer = await this.prisma.customer.findUnique({
      where: { messengerPsid: senderId },
    });

    if (existingCustomer) return existingCustomer;

    return this.prisma.customer.create({
      data: {
        messengerPsid: senderId,
      },
    });
  }

  private isExpired(expiresAt?: Date | null) {
    if (!expiresAt) return false;
    return new Date() > new Date(expiresAt);
  }

  private async sendLanguagePrompt(senderId: string) {
    await this.sendTextMessage(
      senderId,
      `Choose language / Choisissez la langue / Fidio ny fiteny:

FR - Français
MG - Malagasy
EN - English`,
      [
        { content_type: 'text', title: 'FR', payload: 'FR' },
        { content_type: 'text', title: 'MG', payload: 'MG' },
        { content_type: 'text', title: 'EN', payload: 'EN' },
        {
          content_type: 'text',
          title: 'Reset / Réinitialiser / Avereno',
          payload: 'START',
        },
      ],
    );
  }

  private async sendQuoteMessage(
    senderId: string,
    language: SupportedLanguage,
    quote: any & { totalToPayMga: number },
  ) {
    const quoteRateLabel = this.formatQuoteRateForDisplay(
      quote.appliedRate,
      language,
    );

    const messages = {
      EN:
        `☑️ ${quote.destinationAmountCny} Yuan is equivalent to ${quote.exchangeableMga.toLocaleString('en-US')} Ariary.\n` +
        `☑️ Mvola transfer fee is ${quote.feeAmountMga.toLocaleString('en-US')} Ariary.\n` +
        `☑️ Total amount to transfer is ${quote.totalToPayMga.toLocaleString('en-US')} Ariary.\n` +
        `☑️ Rate: ${quoteRateLabel}\n\n` +
        `Reply YES to continue or NO to cancel.\n` +
        `This quote expires in 20 minutes.`,
      FR:
        `☑️ Le montant de ${quote.destinationAmountCny} Yuan correspond à ${quote.exchangeableMga.toLocaleString('fr-FR')} Ariary.\n` +
        `☑️ Les frais de transfert Mvola sont de ${quote.feeAmountMga.toLocaleString('fr-FR')} Ariary.\n` +
        `☑️ Le montant total à transférer est de ${quote.totalToPayMga.toLocaleString('fr-FR')} Ariary.\n` +
        `☑️ Taux: ${quoteRateLabel}\n\n` +
        `Répondez OUI pour continuer ou NON pour annuler.\n` +
        `Ce devis expire dans 20 minutes.`,
      MG:
        `☑️ Ny ${quote.destinationAmountCny} Yuan dia mitovy amin'ny ${quote.exchangeableMga.toLocaleString('fr-FR')} Ariary.\n` +
        `☑️ Ny saram-pandefasana Mvola dia ${quote.feeAmountMga.toLocaleString('fr-FR')} Ariary.\n` +
        `☑️ Ny totaly halefa dia ${quote.totalToPayMga.toLocaleString('fr-FR')} Ariary.\n` +
        `☑️ Taha: ${quoteRateLabel}\n\n` +
        `Valio ENY raha hanohy na TSIA raha hanafoana.\n` +
        `Lany daty ao anatin'ny 20 minitra ity kajy ity.`,
    };

    await this.sendTextMessage(
      senderId,
      messages[language],
      this.getResetQuickReply(language),
    );
  }

  private formatQuoteRateForDisplay(
    appliedRate: number,
    language: SupportedLanguage,
  ) {
    if (!appliedRate || Number.isNaN(appliedRate)) {
      return 'N/A';
    }

    const mgaPerCny = 1 / appliedRate;
    const roundedMgaPerCny = Math.round(mgaPerCny).toLocaleString('en-US');

    const labels: Record<SupportedLanguage, string> = {
      EN: `1 Yuan = ${roundedMgaPerCny} Ariary`,
      FR: `1 Yuan = ${roundedMgaPerCny} Ariary`,
      MG: `1 Yuan = ${roundedMgaPerCny} Ariary`,
    };

    return labels[language];
  }

  private async sendLocalizedMessage(
    senderId: string,
    language: SupportedLanguage,
    key:
      | 'greeting'
      | 'ask_amount'
      | 'invalid_amount'
      | 'confirm_help'
      | 'ask_qr'
      | 'expired'
      | 'waiting_qr_text_only'
      | 'invalid_qr'
      | 'transfer_number'
      | 'ask_transfer_id'
      | 'invalid_transfer_id'
      | 'transfer_id_received'
      | 'waiting_transfer_id_text_only'
      | 'handoff_notice'
      | 'unexpected_image',
  ) {
    const mobileMoneyNumber =
      process.env.MOBILE_MONEY_NUMBER ||
      process.env.MM_TRANSFER_NUMBER ||
      '034 00 000 00';

    const messages: Record<SupportedLanguage, Record<string, string>> = {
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
        transfer_number: `QR received ✅
Please transfer the funds to this Mobile Money number: ${mobileMoneyNumber}`,
        ask_transfer_id:
          'After payment, please send your Mobile Money transfer ID here.',
        invalid_transfer_id:
          'Please send a valid transfer ID using letters/numbers only.',
        transfer_id_received:
          'Transfer ID received ✅.',
        waiting_transfer_id_text_only:
          'Please send your transfer ID as text (not an image).',
        handoff_notice:
          'We are currently sending your payment. Please be patient.',
        unexpected_image:
          'Image received. Please follow the current step or send START to restart.',
      },
      FR: {
        greeting:
          'Bonjour 👋 Appuyez sur le bouton ci-dessous pour demander le taux du jour.',
        ask_amount:
          'Combien voulez-vous recevoir en Yuan? Vous pouvez appuyer sur un bouton ou saisir un montant.',
        invalid_amount:
          'Veuillez envoyer un montant CNY valide.',
        confirm_help: 'Répondez OUI pour continuer ou NON pour annuler.',
        ask_qr:
          'Veuillez envoyer une image valide du QR code Alipay ou WeChat Pay.',
        expired:
          'Votre devis a expiré. Veuillez envoyer un nouveau montant en Ariary.',
        waiting_qr_text_only:
          'Veuillez envoyer une image du QR code, pas un texte.',
        invalid_qr:
          'Je ne peux pas lire cette image. Veuillez envoyer un QR code Alipay ou WeChat Pay clair.',
        transfer_number: `QR reçu ✅
Veuillez transférer les fonds vers ce numéro Mobile Money : ${mobileMoneyNumber}`,
        ask_transfer_id:
          'Après le paiement, veuillez envoyer votre transfert ID Mobile Money ici.',
        invalid_transfer_id:
          'Veuillez envoyer un ID de transfert valide avec lettres/chiffres uniquement.',
        transfer_id_received:
          'ID de transfert reçu ✅. Merci Beaucoup! ',
        waiting_transfer_id_text_only:
          'Veuillez envoyer votre ID de transfert en texte (pas une image).',
        handoff_notice:
          'Nous envoyons actuellement votre paiement. Merci de patienter.',
        unexpected_image:
          "Image reçue. Veuillez suivre l'étape en cours ou envoyer START pour recommencer.",
      },
      MG: {
        greeting:
          'Salama 👋 Tsindrio ny bokotra eto ambany raha hangataka ny tahan’ny androany.',
        ask_amount:
          'Ohatrinona ny Yuan tianao horaisina? Afaka misafidy bokotra ianao na manoratra vola hafa.',
        invalid_amount:
          'Alefaso azafady ny vola CNY marina.',
        confirm_help: 'Valio ENY raha hanohy na TSIA raha hanafoana.',
        ask_qr: 'Alefaso azafady ny sary QR code Alipay na WeChat Pay marina.',
        expired: 'Lany daty ny kajinao. Alefaso vola vaovao amin’ny Ariary.',
        waiting_qr_text_only: 'Alefaso sary QR code fa tsy soratra.',
        invalid_qr:
          'Tsy voavaky ilay sary. Alefaso azafady QR code Alipay na WeChat Pay mazava.',
        transfer_number: `Voaray ny QR ✅
Alefaso amin'ity laharana Mobile Money ity ny vola: ${mobileMoneyNumber}`,
        ask_transfer_id:
          'Rehefa avy mandoa dia alefaso eto ny transfert ID Mobile Money.',
        invalid_transfer_id:
          'Alefaso azafady transfert ID marina.',
        transfer_id_received: 'Voaray ny ID transfert ✅. Misaotra betsaka! ',
        waiting_transfer_id_text_only:
          "Alefaso amin'ny soratra ny ID transfert (fa tsy sary).",
        handoff_notice:
          'Eo ampikarakarana ny fandoavana anao izay. Mba miandrasa kely azafady.',
        unexpected_image:
          'Voaray ny sary. Araho azafady ny dingana ankehitriny na alefaso START hanombohana indray.',
      },
    };

    const quickReplies =
      key === 'greeting'
        ? this.getAskRateQuickReply(language)
        : key === 'ask_amount'
          ? this.getAmountQuickReplies(language)
          : this.getResetQuickReply(language);

    await this.sendTextMessage(senderId, messages[language][key], quickReplies);
  }

  private async getCustomerLanguage(
    senderId: string,
  ): Promise<SupportedLanguage> {
    const session = await this.prisma.messengerSession.findUnique({
      where: { messengerPsid: senderId },
      select: { language: true },
    });

    return (session?.language as SupportedLanguage) || 'EN';
  }

  private async sendFinalStatusMessage(
    senderId: string,
    language: SupportedLanguage,
    result: 'SUCCESS' | 'FAILED',
    transferId?: string,
    failureReason?: string,
  ) {
    const successText: Record<SupportedLanguage, string> = {
      EN: `✅ Payment completed successfully.${transferId ? `\nTransfer ID: ${transferId}` : ''}\nThank you for using MadaPay.`,
      FR: `✅ Paiement effectué avec succès.${transferId ? `\nID de transfert : ${transferId}` : ''}\nMerci d'avoir utilisé MadaPay.`,
      MG: `✅ Vita soa aman-tsara ny fandoavana.${transferId ? `\nID transfert: ${transferId}` : ''}\nMisaotra nampiasa MadaPay.`,
    };

    const failedText: Record<SupportedLanguage, string> = {
      EN: `❌ Your transaction could not be completed.${failureReason ? `\nReason: ${failureReason}` : ''}\nPlease contact support or send START to retry.`,
      FR: `❌ Votre transaction n'a pas pu être finalisée.${failureReason ? `\nRaison : ${failureReason}` : ''}\nVeuillez contacter le support ou envoyer START pour réessayer.`,
      MG: `❌ Tsy tafavita ny transaction-nao.${failureReason ? `\nAntony: ${failureReason}` : ''}\nMifandraisa amin'ny support na alefaso START raha hamerina.`,
    };

    await this.sendTextMessage(
      senderId,
      result === 'SUCCESS' ? successText[language] : failedText[language],
      this.getResetQuickReply(language),
    );
  }
  private getResetQuickReply(language: SupportedLanguage) {
    const resetLabels: Record<SupportedLanguage, string> = {
      EN: 'Reset',
      FR: 'Réinitialiser',
      MG: 'Avereno',
    };

    return [
      {
        content_type: 'text' as const,
        title: resetLabels[language],
        payload: 'START',
      },
    ];
  }

  private getAskRateQuickReply(language: SupportedLanguage) {
    const askRateLabels: Record<SupportedLanguage, string> = {
      EN: 'Ask rate',
      FR: 'Demander le taux',
      MG: 'Hangataka taha',
    };

    return [
      {
        content_type: 'text' as const,
        title: askRateLabels[language],
        payload: 'RATE',
      },
      ...this.getResetQuickReply(language),
    ];
  }

  private async sendCurrentRateMessage(
    senderId: string,
    language: SupportedLanguage,
  ) {
    const rate = await this.prisma.exchangeRate.findFirst({
      where: {
        from: 'MGA',
        to: 'CNY',
        isActive: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!rate) {
      return;
    }

    const rateLabel = this.formatQuoteRateForDisplay(Number(rate.rate), language);

    const messages: Record<SupportedLanguage, string> = {
      EN: `Today’s rate: ${rateLabel}`,
      FR: `Taux du jour : ${rateLabel}`,
      MG: `Tahan’ny androany: ${rateLabel}`,
    };

    await this.sendTextMessage(senderId, messages[language]);
  }

  private getAmountQuickReplies(language: SupportedLanguage) {
    const amountReplies = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000];
    return [
      ...amountReplies.map((amount) => ({
        content_type: 'text' as const,
        title: String(amount),
        payload: String(amount),
      })),
      ...this.getResetQuickReply(language),
    ];
  }

  private async resetSession(senderId: string) {
    await this.prisma.messengerSession.update({
      where: { messengerPsid: senderId },
      data: {
        language: null,
        step: 'CHOOSE_LANGUAGE',
        amountMga: null,
        feeAmountMga: null,
        cnyAmount: null,
        quoteRate: null,
        expiresAt: null,
        qrImageUrl: null,
      },
    });
  }

  private async handoffToHumanAgent(recipientId: string, transferId?: string) {
    const token = process.env.META_PAGE_ACCESS_TOKEN;
    const targetAppId = process.env.META_SECONDARY_RECEIVER_APP_ID;

    if (!token || !targetAppId) return;

    try {
      await fetch(
        `https://graph.facebook.com/v23.0/me/pass_thread_control?access_token=${token}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipient: { id: recipientId },
            target_app_id: Number(targetAppId),
            metadata: transferId
              ? `handoff_after_transfer_id:${transferId}`
              : 'handoff_after_transfer_id',
          }),
        },
      );
    } catch (error) {
      console.error('Failed to handoff thread control:', error);
    }
  }

  private async sendTextMessage(
    recipientId: string,
    text: string,
    quickReplies?: Array<{
      content_type: 'text';
      title: string;
      payload: string;
    }>,
  ) {
    const token = process.env.META_PAGE_ACCESS_TOKEN;

    if (!token) return;

    try {
      await fetch(
        `https://graph.facebook.com/v23.0/me/messages?access_token=${token}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipient: { id: recipientId },
            message: {
              text,
              ...(quickReplies ? { quick_replies: quickReplies } : {}),
            },
          }),
        },
      );
    } catch (error) {
      console.error('Failed to send message:', error);
    }
  }
}