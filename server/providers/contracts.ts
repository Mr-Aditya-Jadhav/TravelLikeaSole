export type Category = 'attraction' | 'food' | 'stay' | 'transport' | 'event';
export type SearchInput = { query: string; topic?: 'general' | 'news'; recencyDays?: number };
export type SearchLead = {
  title: string;
  url: string;
  snippet: string;
  publishedAt: string | null;
  retrievedAt: string;
  sourceType: 'web' | 'news';
};
export type WebPage = {
  url: string;
  title: string;
  text: string;
  publishedAt: string | null;
  retrievedAt: string;
  sourceType: 'web' | 'news';
  category: Category;
};
export type ProviderUsage = {
  inputTokens: number | null;
  outputTokens: number | null;
  credits: number | null;
};
export type SearchOutput = {
  results: SearchLead[];
  requestId: string | null;
  usage: ProviderUsage;
};
export type ExtractOutput = {
  results: WebPage[];
  errors: { url: string; reason: string }[];
  requestId: string | null;
  usage: ProviderUsage;
};
export interface WebProvider {
  search(input: SearchInput): Promise<SearchOutput>;
  extract(urls: string[], question: string): Promise<ExtractOutput>;
}
export type ToolCall = { id: string; name: string; arguments: string };
export type ModelRequest = {
  model: string;
  instructions: string;
  input: unknown[];
  schema: Record<string, unknown>;
  schemaName: string;
  maxOutputTokens: number;
  tools?: unknown[];
  allowTools?: boolean;
};
export type ModelOutput = {
  id: string;
  status: 'completed' | 'incomplete' | 'failed';
  text: string;
  calls: ToolCall[];
  replay: unknown[];
  usage: ProviderUsage;
  refusal: boolean;
};
export interface ModelProvider {
  respond(input: ModelRequest): Promise<ModelOutput>;
}
