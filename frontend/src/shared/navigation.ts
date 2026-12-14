export type MemoryView = 'LATEST' | 'ALL';
export type MediaTypeFilter = 'ALL' | 'IMAGE' | 'VIDEO';
export type AppArea = 'HUB' | 'MEMORIES' | 'ADMIN';
export type SavedNavigation = {
  email: string;
  area: AppArea;
  collectionId?: number;
  albumId?: number;
  memoryView?: MemoryView;
  mediaTypeFilter?: MediaTypeFilter;
  albumPage?: number;
};
