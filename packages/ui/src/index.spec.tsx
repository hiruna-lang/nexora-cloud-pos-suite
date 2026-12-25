import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ErrorState, Pagination, SearchInput } from './index';

describe('@nexora/ui shared workflow components', () => {
  it('renders an explicitly labelled search field and clear action', () => {
    const markup = renderToStaticMarkup(
      <SearchInput
        id="product-search"
        label="Search products"
        value="retail"
        onChange={() => undefined}
        onClear={() => undefined}
      />,
    );

    expect(markup).toContain('for="product-search"');
    expect(markup).toContain('type="search"');
    expect(markup).toContain('aria-label="Clear Search products"');
  });

  it('renders a bounded, accessible pagination control', () => {
    const markup = renderToStaticMarkup(
      <Pagination page={1} pageCount={3} onPageChange={() => undefined} />,
    );

    expect(markup).toContain('aria-label="Pagination"');
    expect(markup).toContain('Page 1 of 3');
    expect(markup).toContain('disabled=""');
    expect(renderToStaticMarkup(<Pagination page={1} pageCount={1} onPageChange={() => undefined} />))
      .toBe('');
  });

  it('exposes error copy through the shared alert semantics', () => {
    const markup = renderToStaticMarkup(
      <ErrorState title="Could not load" description="Try again later." />,
    );

    expect(markup).toContain('role="alert"');
    expect(markup).toContain('Try again later.');
  });
});
