export interface TestStep {
  step_id: string;
  instruction: string;
  expected_outcome: string;
  criticality: 'blocking' | 'major' | 'minor';
}

export interface StepResult {
  step_id: string;
  status: 'completed' | 'failed' | 'error';
  action_taken: string;
  page_summary: PageSummary;
  deviation: string;
}

export interface PageSummary {
  url: string;
  title: string;
  visible_elements: string[];
  error_states: string[];
  layout_notes: string;
}

export interface BrowserCommand {
  action: string;
  args: string[];
}
