import { draftEmailTool } from './draft_email';
import { sendEmailTool } from './send_email';

/**
 * Returns the email tools to be registered in the MCP tool registry.
 */
export function getEmailTools() {
    return [draftEmailTool, sendEmailTool];
}

export { draftEmailTool, sendEmailTool };
