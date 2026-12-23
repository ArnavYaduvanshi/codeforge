/** A file node in the project tree. `fileExtension` has no leading dot. */
export interface TemplateFile {
  filename: string;
  fileExtension: string;
  content: string;
}

/** A folder node; `items` mixes files and sub-folders. */
export interface TemplateFolder {
  folderName: string;
  items: TemplateItem[];
}

export type TemplateItem = TemplateFile | TemplateFolder;

export interface PlaygroundData {
  id: string;
  title: string;
  description: string | null;
  template: string;
}

/**
 * A file open in an editor tab. `id` is the file's full path from the root
 * (for example `src/index.js`), so two files with the same name in different
 * folders never collide.
 */
export interface OpenFile extends TemplateFile {
  id: string;
  hasUnsavedChanges: boolean;
  originalContent: string;
}

export interface LoadingStepProps {
  currentStep: number;
  step: number;
  label: string;
}
