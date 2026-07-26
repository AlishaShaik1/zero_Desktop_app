/**
 * Draft Email Tool (isDestructive: false)
 * Does not send an email, only formats it into a draft for the planner to review and use
 * in a subsequent send_email call.
 */

export const draftEmailTool = {
    name: 'draft_email',
    description: 'Drafts an email to multiple recipients. Returns the formatted draft for review. Does NOT send the email.',
    isDestructive: false,
    argsSchema: {
        type: 'object',
        properties: {
            to: {
                type: 'array',
                items: { type: 'string' },
                description: 'List of email addresses.'
            },
            subject: {
                type: 'string',
                description: 'Subject line of the email.'
            },
            body: {
                type: 'string',
                description: 'Body of the email.'
            }
        },
        required: ['to', 'subject', 'body']
    },
    execute: async (args: Record<string, unknown>) => {
        const { to, subject, body } = args as { to: string[], subject: string, body: string };

        if (!to || to.length === 0) {
            return { success: false, error: 'Recipient list (to) is empty.' };
        }
        if (!subject || !body) {
            return { success: false, error: 'Subject and body are required.' };
        }

        const draft = {
            draftId: require('crypto').randomUUID(),
            to,
            subject,
            body,
            timestamp: new Date().toISOString()
        };

        return {
            success: true,
            data: draft
        };
    }
};
