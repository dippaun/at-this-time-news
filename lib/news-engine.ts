export {
  loadNewsEngineModel,
  cleanPublisherName,
  verifyNewsSource,
  matchKalavadTaluka,
  hasRealArticleBody,
  detectNewsBeat,
  evaluateNewsCandidate,
} from './news-engine.mjs';

export interface NewsCandidateInput {
  title?: string;
  headline?: string;
  summary?: string;
  excerpt?: string;
  body?: string;
  description?: string;
  publisher?: string;
  source?: string;
  link?: string;
  url?: string;
  publishedAt?: string | number | Date | null;
  published_at?: string | number | Date | null;
}

export interface NewsDecision {
  isNews: boolean;
  score: number;
  beat: string;
  category: string;
  place: string;
  sourceName: string;
  reasons: string[];
  hardFailReason?: string;
}
