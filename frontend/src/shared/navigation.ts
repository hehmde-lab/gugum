export type MemoryView = 'LATEST' | 'ALL';
export type MediaTypeFilter = 'ALL' | 'IMAGE' | 'VIDEO';
export type SavedNavigation = {
  email: string;
  collectionId?: number;
  albumId?: number;
  memoryView?: MemoryView;
  mediaTypeFilter?: MediaTypeFilter;
  albumPage?: number;
};
