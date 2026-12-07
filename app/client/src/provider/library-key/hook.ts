import { use } from 'react';

import { Context, type LibraryKeyContext } from './context';

export const useLibraryKey = (): LibraryKeyContext => use(Context);
