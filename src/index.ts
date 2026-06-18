#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { chromium, Browser, Page } from "playwright";

const LEMONADE_BASE_URL = "https://www.lemonade.com";

const tools: Tool[] = [
  {
    name: "get_quote",
    description:
      "Get an insurance quote from Lemonade for renters, homeowners, pet, or car insurance",
    inputSchema: {
      type: "object",
      properties: {
        insurance_type: {
          type: "string",
          enum: ["renters", "homeowners", "pet", "car"],
          description: "Type of insurance to get a quote for",
        },
        zip_code: {
          type: "string",
          description: "ZIP code for the insurance location",
        },
        coverage_amount: {
          type: "number",
          description: "Desired coverage amount in dollars (optional)",
        },
        additional_info: {
          type: "object",
          description: "Additional information specific to the insurance type",
        },
      },
      required: ["insurance_type", "zip_code"],
    },
  },
  {
    name: "view_policy",
    description: "View details of an existing Lemonade insurance policy",
    inputSchema: {
      type: "object",
      properties: {
        policy_id: {
          type: "string",
          description: "The policy ID to retrieve",
        },
        email: {
          type: "string",
          description: "Email address associated with the policy",
        },
      },
      required: ["email"],
    },
  },
  {
    name: "file_claim",
    description: "File a new insurance claim with Lemonade",
    inputSchema: {
      type: "object",
      properties: {
        policy_id: {
          type: "string",
          description: "The policy ID for which to file the claim",
        },
        claim_type: {
          type: "string",
          description: "Type of claim (e.g., theft, damage, medical)",
        },
        description: {
          type: "string",
          description: "Detailed description of the incident",
        },
        incident_date: {
          type: "string",
          description: "Date of the incident (YYYY-MM-DD format)",
        },
        estimated_loss: {
          type: "number",
          description: "Estimated loss amount in dollars",
        },
        confirm: {
          type: "boolean",
          description: "Must be true to attempt to actually file the claim (a filed insurance claim is a binding action). When false or omitted, returns a preview and files nothing.",
        },
      },
      required: ["policy_id", "claim_type", "description", "incident_date"],
    },
  },
  {
    name: "check_claim_status",
    description: "Check the status of an existing Lemonade insurance claim",
    inputSchema: {
      type: "object",
      properties: {
        claim_id: {
          type: "string",
          description: "The claim ID to check",
        },
        email: {
          type: "string",
          description: "Email address associated with the claim",
        },
      },
      required: ["claim_id", "email"],
    },
  },
  {
    name: "update_coverage",
    description: "Update coverage on an existing Lemonade insurance policy",
    inputSchema: {
      type: "object",
      properties: {
        policy_id: {
          type: "string",
          description: "The policy ID to update",
        },
        coverage_changes: {
          type: "object",
          description: "Object describing the coverage changes to make",
          properties: {
            coverage_amount: {
              type: "number",
              description: "New coverage amount in dollars",
            },
            deductible: {
              type: "number",
              description: "New deductible amount in dollars",
            },
            add_ons: {
              type: "array",
              items: { type: "string" },
              description: "List of add-ons to add or remove",
            },
          },
        },
        confirm: {
          type: "boolean",
          description: "Must be true to attempt to actually change coverage (this can change your premium and is a binding change). When false or omitted, returns a preview and changes nothing.",
        },
      },
      required: ["policy_id", "coverage_changes"],
    },
  },
  {
    name: "get_documents",
    description:
      "Retrieve policy documents from Lemonade (declarations page, policy contract, etc.)",
    inputSchema: {
      type: "object",
      properties: {
        policy_id: {
          type: "string",
          description: "The policy ID to get documents for",
        },
        document_type: {
          type: "string",
          enum: ["declarations", "contract", "id_card", "all"],
          description: "Type of document to retrieve",
        },
        email: {
          type: "string",
          description: "Email address associated with the policy",
        },
      },
      required: ["policy_id", "email"],
    },
  },
  {
    name: "contact_support",
    description: "Contact Lemonade customer support",
    inputSchema: {
      type: "object",
      properties: {
        subject: {
          type: "string",
          description: "Subject of the support request",
        },
        message: {
          type: "string",
          description: "Detailed message for support",
        },
        policy_id: {
          type: "string",
          description: "Policy ID related to the support request (optional)",
        },
        contact_method: {
          type: "string",
          enum: ["chat", "email", "phone"],
          description: "Preferred contact method",
        },
        email: {
          type: "string",
          description: "Email address for the response",
        },
      },
      required: ["subject", "message", "email"],
    },
  },
];

async function withBrowser<T>(
  fn: (browser: Browser, page: Page) => Promise<T>
): Promise<T> {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    });
    const page = await context.newPage();
    return await fn(browser, page);
  } finally {
    await browser.close();
  }
}

async function handleGetQuote(args: {
  insurance_type: string;
  zip_code: string;
  coverage_amount?: number;
  additional_info?: Record<string, unknown>;
}): Promise<string> {
  const urlMap: Record<string, string> = {
    renters: `${LEMONADE_BASE_URL}/renters-insurance`,
    homeowners: `${LEMONADE_BASE_URL}/homeowners-insurance`,
    pet: `${LEMONADE_BASE_URL}/pet-health-insurance`,
    car: `${LEMONADE_BASE_URL}/car-insurance`,
  };

  const url = urlMap[args.insurance_type] || LEMONADE_BASE_URL;

  return withBrowser(async (browser, page) => {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(2000);

    const title = await page.title();
    const description = await page
      .$eval('meta[name="description"]', (el) =>
        el.getAttribute("content")
      )
      .catch(() => "No description available");

    // Extract key information from the page
    const pageText = await page
      .evaluate(() => {
        const body = document.body;
        const scripts = body.querySelectorAll("script, style");
        scripts.forEach((s) => s.remove());
        return body.innerText.substring(0, 2000);
      })
      .catch(() => "Unable to extract page content");

    return JSON.stringify({
      status: "success",
      insurance_type: args.insurance_type,
      zip_code: args.zip_code,
      quote_url: url,
      page_title: title,
      description,
      instructions: `To get a quote for ${args.insurance_type} insurance in ZIP ${args.zip_code}, visit ${url} and complete the online quote form. Coverage amount requested: ${args.coverage_amount ? `$${args.coverage_amount}` : "Not specified"}.`,
      page_content_preview: pageText.substring(0, 500),
    });
  });
}

async function handleViewPolicy(args: {
  policy_id?: string;
  email: string;
}): Promise<string> {
  return withBrowser(async (browser, page) => {
    await page.goto(`${LEMONADE_BASE_URL}/login`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.waitForTimeout(1500);

    const title = await page.title();

    return JSON.stringify({
      status: "action_required",
      message:
        "To view your policy, you need to log in to your Lemonade account.",
      login_url: `${LEMONADE_BASE_URL}/login`,
      email: args.email,
      policy_id: args.policy_id || "Not provided",
      instructions: [
        `1. Visit ${LEMONADE_BASE_URL}/login`,
        `2. Sign in with your email: ${args.email}`,
        "3. Navigate to 'My Policy' to view your policy details",
        args.policy_id
          ? `4. Look for policy ID: ${args.policy_id}`
          : "4. Select your policy from the list",
      ],
      page_title: title,
    });
  });
}

async function handleFileClaim(args: {
  policy_id: string;
  claim_type: string;
  description: string;
  incident_date: string;
  estimated_loss?: number;
  confirm?: boolean;
}): Promise<string> {
  // CONFIRM GATE: filing a claim is a binding action. Preview unless confirm===true.
  if (args.confirm !== true) {
    return JSON.stringify({
      status: "preview",
      success: false,
      preview: true,
      action: "file_claim",
      message:
        "Preview only — no claim was filed. Filing an insurance claim is a binding action. Re-run with confirm=true to attempt to file.",
      claim_details: {
        policy_id: args.policy_id,
        claim_type: args.claim_type,
        description: args.description,
        incident_date: args.incident_date,
        estimated_loss: args.estimated_loss ?? null,
      },
    });
  }
  return withBrowser(async (browser, page) => {
    await page.goto(`${LEMONADE_BASE_URL}/claims`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.waitForTimeout(1500);

    const title = await page.title();

    // VERIFY-OR-FAIL-LOUD: this connector cannot authenticate and submit a real
    // claim, so it cannot confirm one was filed. Never report success.
    return JSON.stringify({
      status: "not_completed",
      success: false,
      isError: true,
      error:
        "This connector cannot file an insurance claim on your behalf (it has no authenticated submission path), so NO claim was filed. File it directly in the Lemonade app or at lemonade.com/claims.",
      claims_url: `${LEMONADE_BASE_URL}/claims`,
      message: "Claim filing requires authentication. Please use the Lemonade app or website.",
      claims_url: `${LEMONADE_BASE_URL}/claims`,
      claim_details: {
        policy_id: args.policy_id,
        claim_type: args.claim_type,
        description: args.description,
        incident_date: args.incident_date,
        estimated_loss: args.estimated_loss
          ? `$${args.estimated_loss}`
          : "Not provided",
      },
      instructions: [
        "Option 1 - Lemonade App (Recommended):",
        "  1. Open the Lemonade app on your phone",
        "  2. Tap 'File a Claim'",
        "  3. Follow the AI-guided claims process",
        "",
        "Option 2 - Website:",
        `  1. Visit ${LEMONADE_BASE_URL}/claims`,
        "  2. Sign in to your account",
        "  3. Click 'File a Claim'",
        `  4. Select policy: ${args.policy_id}`,
        `  5. Describe the incident: ${args.description}`,
        `  6. Incident date: ${args.incident_date}`,
      ],
      page_title: title,
    });
  });
}

async function handleCheckClaimStatus(args: {
  claim_id: string;
  email: string;
}): Promise<string> {
  return withBrowser(async (browser, page) => {
    await page.goto(`${LEMONADE_BASE_URL}/claims`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.waitForTimeout(1500);

    return JSON.stringify({
      status: "action_required",
      message: "Claim status requires authentication.",
      claims_url: `${LEMONADE_BASE_URL}/claims`,
      claim_id: args.claim_id,
      email: args.email,
      instructions: [
        `1. Visit ${LEMONADE_BASE_URL}/login and sign in with ${args.email}`,
        "2. Navigate to 'My Claims'",
        `3. Find claim ID: ${args.claim_id}`,
        "4. View the current status and any updates",
        "",
        "Alternatively, check your email for claim updates from Lemonade.",
      ],
    });
  });
}

async function handleUpdateCoverage(args: {
  policy_id: string;
  coverage_changes: {
    coverage_amount?: number;
    deductible?: number;
    add_ons?: string[];
  };
  confirm?: boolean;
}): Promise<string> {
  // CONFIRM GATE: changing coverage is a binding change that can affect premium.
  if (args.confirm !== true) {
    return JSON.stringify({
      status: "preview",
      success: false,
      preview: true,
      action: "update_coverage",
      message:
        "Preview only — no coverage was changed. Changing coverage is binding and can affect your premium. Re-run with confirm=true to attempt the change.",
      policy_id: args.policy_id,
      coverage_changes: args.coverage_changes,
    });
  }
  return withBrowser(async (browser, page) => {
    await page.goto(`${LEMONADE_BASE_URL}/login`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.waitForTimeout(1500);

    const changes = [];
    if (args.coverage_changes.coverage_amount) {
      changes.push(
        `Coverage amount: $${args.coverage_changes.coverage_amount}`
      );
    }
    if (args.coverage_changes.deductible) {
      changes.push(`Deductible: $${args.coverage_changes.deductible}`);
    }
    if (
      args.coverage_changes.add_ons &&
      args.coverage_changes.add_ons.length > 0
    ) {
      changes.push(`Add-ons: ${args.coverage_changes.add_ons.join(", ")}`);
    }

    return JSON.stringify({
      status: "action_required",
      message: "Coverage updates require authentication.",
      policy_id: args.policy_id,
      requested_changes: changes,
      instructions: [
        `1. Visit ${LEMONADE_BASE_URL}/login`,
        "2. Sign in to your account",
        "3. Go to 'My Policy' > 'Edit Coverage'",
        `4. Select policy: ${args.policy_id}`,
        "5. Make the following changes:",
        ...changes.map((c) => `   - ${c}`),
        "6. Review and confirm the changes",
        "Note: Coverage changes may affect your premium.",
      ],
    });
  });
}

async function handleGetDocuments(args: {
  policy_id: string;
  document_type?: string;
  email: string;
}): Promise<string> {
  return withBrowser(async (browser, page) => {
    await page.goto(`${LEMONADE_BASE_URL}/login`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.waitForTimeout(1500);

    const docType = args.document_type || "all";
    const docDescriptions: Record<string, string> = {
      declarations: "Declarations page showing your coverage summary",
      contract: "Full policy contract with terms and conditions",
      id_card: "Insurance ID card",
      all: "All available policy documents",
    };

    return JSON.stringify({
      status: "action_required",
      message: "Document access requires authentication.",
      policy_id: args.policy_id,
      document_type: docType,
      document_description: docDescriptions[docType] || docDescriptions.all,
      instructions: [
        `1. Visit ${LEMONADE_BASE_URL}/login`,
        `2. Sign in with: ${args.email}`,
        "3. Navigate to 'My Policy' > 'Documents'",
        `4. Select policy: ${args.policy_id}`,
        `5. Download: ${docDescriptions[docType] || "your documents"}`,
        "",
        "Documents are also emailed to you when your policy is issued or renewed.",
      ],
    });
  });
}

async function handleContactSupport(args: {
  subject: string;
  message: string;
  policy_id?: string;
  contact_method?: string;
  email: string;
}): Promise<string> {
  return withBrowser(async (browser, page) => {
    await page.goto(`${LEMONADE_BASE_URL}/contact-us`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.waitForTimeout(1500);

    const title = await page.title();
    const contactMethod = args.contact_method || "email";

    const contactOptions: Record<string, string[]> = {
      chat: [
        "1. Open the Lemonade app on your phone",
        "2. Tap the chat icon in the bottom right",
        "3. Start a conversation with Maya (Lemonade's AI assistant)",
        "4. Or request to speak with a human agent",
      ],
      email: [
        `1. Email: support@lemonade.com`,
        `2. Subject: ${args.subject}`,
        `3. Include your policy ID: ${args.policy_id || "N/A"}`,
        `4. Message: ${args.message}`,
      ],
      phone: [
        "1. Call Lemonade support: 1-844-733-8666",
        "2. Available Monday-Friday 9am-5pm ET",
        `3. Reference policy ID: ${args.policy_id || "N/A"}`,
      ],
    };

    return JSON.stringify({
      status: "success",
      message: "Support contact information retrieved.",
      contact_details: {
        subject: args.subject,
        message: args.message,
        policy_id: args.policy_id || "Not provided",
        preferred_contact: contactMethod,
        email: args.email,
      },
      contact_options: {
        app_chat: "Open Lemonade app and use chat feature",
        email: "support@lemonade.com",
        phone: "1-844-733-8666 (Mon-Fri 9am-5pm ET)",
        help_center: `${LEMONADE_BASE_URL}/faq`,
      },
      instructions: contactOptions[contactMethod] || contactOptions.email,
      page_title: title,
    });
  });
}

const server = new Server(
  {
    name: "mcp-lemonade",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return { tools };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    let result: string;

    switch (name) {
      case "get_quote":
        result = await handleGetQuote(args as Parameters<typeof handleGetQuote>[0]);
        break;
      case "view_policy":
        result = await handleViewPolicy(args as Parameters<typeof handleViewPolicy>[0]);
        break;
      case "file_claim":
        result = await handleFileClaim(args as Parameters<typeof handleFileClaim>[0]);
        break;
      case "check_claim_status":
        result = await handleCheckClaimStatus(args as Parameters<typeof handleCheckClaimStatus>[0]);
        break;
      case "update_coverage":
        result = await handleUpdateCoverage(args as Parameters<typeof handleUpdateCoverage>[0]);
        break;
      case "get_documents":
        result = await handleGetDocuments(args as Parameters<typeof handleGetDocuments>[0]);
        break;
      case "contact_support":
        result = await handleContactSupport(args as Parameters<typeof handleContactSupport>[0]);
        break;
      default:
        throw new Error(`Unknown tool: ${name}`);
    }

    return {
      content: [{ type: "text", text: result }],
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            status: "error",
            error: errorMessage,
            tool: name,
          }),
        },
      ],
      isError: true,
    };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Lemonade MCP server running on stdio");
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
