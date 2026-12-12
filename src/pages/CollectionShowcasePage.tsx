import React, { useEffect } from 'react';
import { CollectionShowcase } from '../components/storefront/CollectionShowcase';

export function CollectionShowcasePage() {
  useEffect(() => {
    document.title = 'Collection Showcase | Outfits By KD';
  }, []);

  return <CollectionShowcase />;
}
