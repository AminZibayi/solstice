export type FormProvider = 'generic' | 'formspree' | 'web3forms' | 'webhook';

export interface InquiryFormConfig {
  formProvider: FormProvider;
  formEndpoint: string;
  accessKey?: string;
  demoMode: boolean;
}

export interface InquiryPayload {
  name: string;
  email: string;
  phone?: string;
  projectType?: string;
  budget?: string;
  message: string;
  locale?: string;
  projectId?: string;
  projectTitle?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
  landing_page?: string;
  referrer?: string;
  [key: string]: string | undefined;
}

export interface InquiryResult {
  ok: boolean;
  mode: 'demo' | 'live' | 'error';
  message: string;
  payload: InquiryPayload;
}

export async function submitInquiry(
  config: InquiryFormConfig,
  payload: InquiryPayload
): Promise<InquiryResult> {
  const endpoint = config.formEndpoint?.trim() ?? '';

  if (config.demoMode || !endpoint) {
    await new Promise((resolve) => setTimeout(resolve, 420));
    return {
      ok: true,
      mode: 'demo',
      message: 'Demo mode: inquiry payload validated locally without external transmission.',
      payload,
    };
  }

  try {
    let url = endpoint;
    let body: BodyInit;
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };

    switch (config.formProvider) {
      case 'web3forms': {
        url = endpoint || 'https://api.web3forms.com/submit';
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify({
          access_key: config.accessKey ?? '',
          subject: payload.projectTitle
            ? `Solstice Inquiry — ${payload.projectTitle}`
            : 'Solstice Studio Inquiry',
          from_name: payload.name,
          ...payload,
        });
        break;
      }
      case 'formspree': {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify({
          ...payload,
          _replyto: payload.email,
          _subject: payload.projectTitle
            ? `Solstice Inquiry — ${payload.projectTitle}`
            : 'Solstice Studio Inquiry',
        });
        break;
      }
      case 'webhook':
      case 'generic':
      default: {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify({
          submittedAt: new Date().toISOString(),
          ...payload,
        });
        break;
      }
    }

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body,
    });

    if (!response.ok) {
      return {
        ok: false,
        mode: 'error',
        message: `Submission failed with status ${response.status}.`,
        payload,
      };
    }

    return {
      ok: true,
      mode: 'live',
      message: 'Inquiry delivered successfully.',
      payload,
    };
  } catch (error) {
    return {
      ok: false,
      mode: 'error',
      message: error instanceof Error ? error.message : 'Network error submitting inquiry.',
      payload,
    };
  }
}
