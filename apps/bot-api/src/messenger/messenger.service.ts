import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../db/prisma.service';
import { QuotesService } from '../quotes/quotes.service';
import {
  type BotReplyTemplateKey,
  defaultReplyTemplate,
  type SupportedLanguage,
} from './bot-reply-templates';

@Injectable()
export class MessengerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly quotesService: QuotesService,
  ) {}

  verifyWebhook(mode: string, token: string, challenge: string) {
    const verifyToken = process.env.META_VERIFY_TOKEN?.trim();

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
      const liveEvents = Array.isArray(entry.messaging) ? entry.messaging : [];
      const standbyEvents = Array.isArray(entry.standby) ? entry.standby : [];

      for (const event of liveEvents) {
        await this.handleMessengerEvent(event, false);
      }

      for (const event of standbyEvents) {
        await this.handleMessengerEvent(event, true);
      }
    }

    return { status: 'EVENT_RECEIVED' };
  }

  private async handleMessengerEvent(event: any, isStandbyEvent: boolean) {
    // Meta can send echoes of messages created by this Page; never treat them as user input.
    if (event.message?.is_echo) return;

    const senderId = event.sender?.id;
    const text = event.message?.text?.trim();
    const quickReplyPayload = event.message?.quick_reply?.payload?.trim();
    const attachments = event.message?.attachments || [];

    if (!senderId) return;

    if (isStandbyEvent) {
      await this.takeThreadControl(senderId, 'resume_bot_after_agent_done');
    }

    if (text || quickReplyPayload) {
      await this.handleIncomingText(senderId, quickReplyPayload || text);
      return;
    }

    if (attachments.length > 0) {
      await this.handleIncomingAttachments(senderId, attachments);
    }
  }

  private async handleIncomingText(senderId: string, text: string) {
    const normalized = text.trim().toUpperCase();

    const session = await this.prisma.messengerSession.findUnique({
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
    key: Exclude<BotReplyTemplateKey, 'final_success' | 'final_failed'>,
  ) {
    const mobileMoneyNumber =
      process.env.MOBILE_MONEY_NUMBER ||
      process.env.MM_TRANSFER_NUMBER ||
      '034 00 000 00';

    const quickReplies =
      key === 'greeting'
        ? this.getAskRateQuickReply(language)
        : key === 'ask_amount'
          ? this.getAmountQuickReplies(language)
          : this.getResetQuickReply(language);
    const template = await this.getReplyTemplate(language, key);
    const message = this.interpolateTemplate(template, {
      mobileMoneyNumber,
    });

    await this.sendTextMessage(senderId, message, quickReplies);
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
    const successTemplate = await this.getReplyTemplate(
      language,
      'final_success',
    );
    const failedTemplate = await this.getReplyTemplate(
      language,
      'final_failed',
    );

    const successText = this.interpolateTemplate(successTemplate, {
      transferIdLine: transferId
        ? language === 'FR'
          ? `\nID de transfert : ${transferId}`
          : language === 'MG'
            ? `\nID transfert: ${transferId}`
            : `\nTransfer ID: ${transferId}`
        : '',
    });
    const failedText = this.interpolateTemplate(failedTemplate, {
      failureReasonLine: failureReason
        ? language === 'FR'
          ? `\nRaison : ${failureReason}`
          : language === 'MG'
            ? `\nAntony: ${failureReason}`
            : `\nReason: ${failureReason}`
        : '',
    });

    await this.sendTextMessage(
      senderId,
      result === 'SUCCESS' ? successText : failedText,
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

    const rateLabel = this.formatQuoteRateForDisplay(
      Number(rate.rate),
      language,
    );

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

  private getMetaPageAccessToken(): string {
    const token = process.env.META_PAGE_ACCESS_TOKEN?.trim();
    if (!token) {
      throw new Error('META_PAGE_ACCESS_TOKEN is not configured.');
    }
    return token;
  }

  private async postMetaRequest(
    endpoint: string,
    payload: Record<string, unknown>,
  ): Promise<any> {
    const token = this.getMetaPageAccessToken();
    const url = new URL(`https://graph.facebook.com/v23.0/${endpoint}`);
    url.searchParams.set('access_token', token);

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });

    const responseText = await response.text();
    let responseBody: any = null;
    try {
      responseBody = responseText ? JSON.parse(responseText) : null;
    } catch {
      responseBody = null;
    }

    if (!response.ok) {
      const metaError = responseBody?.error;
      console.error('Meta Graph API request failed', {
        endpoint,
        status: response.status,
        errorCode: metaError?.code,
        errorSubcode: metaError?.error_subcode,
        message: metaError?.message || responseText.slice(0, 500),
      });
      throw new Error(`Meta Graph API request failed: ${endpoint} returned HTTP ${response.status}.`);
    }

    return responseBody;
  }

  private async takeThreadControl(
    recipientId: string,
    metadata = 'resume_bot',
  ) {
    try {
      await this.postMetaRequest('me/take_thread_control', {
        recipient: { id: recipientId },
        metadata,
      });
    } catch (error) {
      console.error('Failed to take Messenger thread control:', error);
    }
  }

  private async handoffToHumanAgent(recipientId: string, transferId?: string) {
    const targetAppId = process.env.META_SECONDARY_RECEIVER_APP_ID;
    if (!targetAppId) {
      console.warn('META_SECONDARY_RECEIVER_APP_ID is not configured; skipping human handoff.');
      return;
    }

    const parsedTargetAppId = Number(targetAppId);
    if (!Number.isSafeInteger(parsedTargetAppId) || parsedTargetAppId <= 0) {
      console.error('META_SECONDARY_RECEIVER_APP_ID must be a valid positive integer.');
      return;
    }

    try {
      await this.postMetaRequest('me/pass_thread_control', {
        recipient: { id: recipientId },
        target_app_id: parsedTargetAppId,
        metadata: transferId
          ? `handoff_after_transfer_id:${transferId}`
          : 'handoff_after_transfer_id',
      });
    } catch (error) {
      console.error('Failed to hand off Messenger thread:', error);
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
    await this.postMetaRequest('me/messages', {
      recipient: { id: recipientId },
      message: {
        text,
        ...(quickReplies ? { quick_replies: quickReplies } : {}),
      },
    });
  }

  private async getReplyTemplate(
    language: SupportedLanguage,
    key: BotReplyTemplateKey,
  ) {
    const storedTemplate = await this.prisma.botReplyTemplate.findUnique({
      where: {
        key_language: {
          key,
          language,
        },
      },
      select: { content: true },
    });

    return storedTemplate?.content || defaultReplyTemplate(language, key);
  }

  private interpolateTemplate(
    template: string,
    variables: Record<string, string>,
  ) {
    return Object.entries(variables).reduce(
      (acc, [token, value]) => acc.replaceAll(`{{${token}}}`, value),
      template,
    );
  }
}
