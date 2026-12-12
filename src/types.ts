export type QuestionCategory =
  | 'quran'
  | 'hadith'
  | 'aqeedah'
  | 'fiqh'
  | 'seerah'
  | 'akhlaq'
  | 'objective'
  | 'essay'
  | 'calculation';

export interface RubricQuestion {
  id: string;
  order: number;
  title: string;
  category: QuestionCategory;
  maxMarks: number;
  modelAnswer: string;
  gradingNotes: string;
  bookName?: string;
  passageTitle?: string;
  passageText?: string;
}

export interface Rubric {
  id: string;
  title: string;
  gradeLevel: string;
  section?: string;
  examDate?: string;
  subject: string;
  books?: string[];
  totalMarks: number;
  passPercentage: number;
  createdAt: string;
  updatedAt: string;
  questions: RubricQuestion[];
  sourceThumbnails?: string[];
}

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export interface GradedQuestionResult {
  questionId: string;
  questionTitle: string;
  maxMarks: number;
  score: number;
  studentAnswerSummary: string;
  ocrTranscribedText?: string;
  lexicalMatchPercent?: number;
  matchedKeywords?: string[];
  missingKeywords?: string[];
  aiFeedback: string;
  confidence: ConfidenceLevel;
}

export interface StudentExamResult {
  id: string;
  rubricId: string;
  rubricTitle: string;
  gradeLevel?: string;
  studentName: string;
  examNumber: string;
  section: string;
  totalScore: number;
  maxTotalMarks: number;
  percentage: number;
  passed: boolean;
  gradeLabel: string;
  questionResults: GradedQuestionResult[];
  teacherNotes: string;
  gradedAt: string;
  paperThumbnail?: string;
  fullOcrText?: string;
}

export interface ExamPageImage {
  id: string;
  dataUrl: string;
  mimeType: string;
  base64: string;
  rotation: number;
}

export interface AiGradePaperResponse {
  studentName: string;
  examNumber: string;
  section: string;
  generalNotes: string;
  fullOcrText?: string;
  questions: Array<{
    questionId: string;
    score: number;
    ocrTranscribedText: string;
    studentAnswerSummary: string;
    lexicalMatchPercent: number;
    matchedKeywords: string[];
    missingKeywords: string[];
    feedback: string;
    confidence: ConfidenceLevel;
  }>;
}

export interface TeacherProfile {
  teacherName: string;
  schoolName: string;
  governorate: string;
  defaultSubject: string;
}

export interface ExamHeaderData {
  school_name: string;
  subject: string;
  grade: string;
  exam_title: string;
  exam_date?: string;
  duration: string;
  total_marks: number;
}

export interface ExamParagraphQuestionData {
  id: string;
  question_text: string;
  marks: number;
  model_answer?: string;
  bookName?: string;
}

export interface ExamParagraphData {
  paragraph_id: number;
  id: string;
  title?: string;
  bookName?: string;
  extracted_text: string;
  direction: 'auto' | 'rtl' | 'ltr';
  sourceImageUrl?: string;
  questions: ExamParagraphQuestionData[];
}

export interface ExamDocumentData {
  exam_header: ExamHeaderData;
  paragraphs: ExamParagraphData[];
}
