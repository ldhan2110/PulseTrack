import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ZoomableImage } from './ZoomableImage';

function transform() {
  return (screen.getByAltText('shot') as HTMLImageElement).style.transform;
}

describe('ZoomableImage', () => {
  it('zooms in, out and resets via buttons', () => {
    render(<ZoomableImage src="/x.png" alt="shot" />);
    expect(screen.getByText('100%')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(screen.getByText('125%')).toBeInTheDocument();
    expect(transform()).toContain('scale(1.25)');

    fireEvent.click(screen.getByRole('button', { name: 'Reset zoom' }));
    expect(screen.getByText('100%')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(screen.getByText('80%')).toBeInTheDocument();
  });

  it('supports keyboard and mouse wheel zoom', () => {
    render(<ZoomableImage src="/x.png" alt="shot" />);
    fireEvent.keyDown(window, { key: '+' });
    expect(screen.getByText('125%')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: '0' });
    expect(screen.getByText('100%')).toBeInTheDocument();

    fireEvent.wheel(screen.getByTestId('zoom-viewport'), { deltaY: -100 });
    expect(screen.getByText('125%')).toBeInTheDocument();
    fireEvent.wheel(screen.getByTestId('zoom-viewport'), { deltaY: 100 });
    expect(screen.getByText('100%')).toBeInTheDocument();
  });

  it('toggles 200% on double-click', () => {
    render(<ZoomableImage src="/x.png" alt="shot" />);
    fireEvent.doubleClick(screen.getByTestId('zoom-viewport'));
    expect(screen.getByText('200%')).toBeInTheDocument();
    fireEvent.doubleClick(screen.getByTestId('zoom-viewport'));
    expect(screen.getByText('100%')).toBeInTheDocument();
  });
});
