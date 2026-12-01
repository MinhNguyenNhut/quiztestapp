import { useState, useRef, type ChangeEvent } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Button,
  Box,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import ImageIcon from '@mui/icons-material/Image';

const MAX_IMAGE_SIZE_BYTES = 2 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

interface ImageUploadModalProps {
  open: boolean;
  onClose: () => void;
  onInsert: (url: string, alt: string) => void;
}

export default function ImageUploadModal({ open, onClose, onInsert }: ImageUploadModalProps) {
  const { t } = useTranslation();
  const [url, setUrl] = useState('');
  const [alt, setAlt] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileReaderRef = useRef<FileReader | null>(null);
  const [uploadError, setUploadError] = useState<
    'fileTooLarge' | 'unsupportedFileType' | 'fileReadFailed' | null
  >(null);

  const handleInsert = () => {
    if (previewUrl.trim()) {
      onInsert(previewUrl.trim(), alt.trim());
      reset();
      onClose();
    }
  };

  const reset = () => {
    fileReaderRef.current?.abort();
    fileReaderRef.current = null;
    if (fileInputRef.current) fileInputRef.current.value = '';
    setUrl('');
    setAlt('');
    setPreviewUrl('');
    setUploadError(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleUrlChange = (value: string) => {
    fileReaderRef.current?.abort();
    fileReaderRef.current = null;
    setUploadError(null);
    setUrl(value);
    setPreviewUrl(value);
  };

  const handleFileSelect = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    fileReaderRef.current?.abort();
    fileReaderRef.current = null;
    if (!file) return;

    setUploadError(null);
    setUrl('');
    setPreviewUrl('');
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setUploadError('unsupportedFileType');
      return;
    }
    if (file.size === 0) {
      setUploadError('fileReadFailed');
      return;
    }
    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      setUploadError('fileTooLarge');
      return;
    }

    const reader = new FileReader();
    fileReaderRef.current = reader;
    reader.onload = () => {
      if (fileReaderRef.current !== reader) return;
      fileReaderRef.current = null;
      if (
        typeof reader.result !== 'string' ||
        !reader.result.startsWith(`data:${file.type};base64,`)
      ) {
        setUploadError('fileReadFailed');
        return;
      }
      setPreviewUrl(reader.result);
    };
    reader.onerror = () => {
      if (fileReaderRef.current !== reader) return;
      fileReaderRef.current = null;
      setUploadError('fileReadFailed');
    };
    reader.readAsDataURL(file);
  };

  return (
    <Dialog open={open} onClose={handleClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <ImageIcon color="primary" />
        {t('richTextEditor.imageModal.title')}
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2, mt: 1 }}>
          {t('richTextEditor.imageModal.description')}
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ mb: 2, display: 'block' }}>
          {t('richTextEditor.imageModal.storageNotice')}
        </Typography>
        <TextField
          autoFocus
          fullWidth
          label={t('richTextEditor.imageModal.urlLabel')}
          placeholder={t('richTextEditor.imageModal.urlPlaceholder')}
          value={url}
          onChange={(e) => handleUrlChange(e.target.value)}
          variant="outlined"
          sx={{ mb: 2 }}
        />
        <Box
          sx={{
            border: '2px dashed',
            borderColor: 'divider',
            borderRadius: 2,
            p: 3,
            textAlign: 'center',
            cursor: 'pointer',
            bgcolor: 'action.hover',
            '&:hover': { borderColor: 'primary.main', bgcolor: 'action.selected' },
            mb: 2,
          }}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
          }}
          aria-label={t('richTextEditor.imageModal.uploadAria')}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            hidden
            onChange={handleFileSelect}
          />
          <Typography color="text.secondary" variant="body2">
            {t('richTextEditor.imageModal.uploadHint')}
          </Typography>
          <Typography color="text.disabled" variant="caption">
            {t('richTextEditor.imageModal.uploadFileTypes')}
          </Typography>
        </Box>
        {uploadError && (
          <Typography color="error" variant="body2" sx={{ mb: 2 }}>
            {t(`richTextEditor.imageModal.${uploadError}`)}
          </Typography>
        )}
        <TextField
          fullWidth
          label={t('richTextEditor.imageModal.altLabel')}
          placeholder={t('richTextEditor.imageModal.altPlaceholder')}
          value={alt}
          onChange={(e) => setAlt(e.target.value)}
          variant="outlined"
          size="small"
        />
        {previewUrl && (
          <Box sx={{ mt: 2, borderRadius: 2, overflow: 'hidden', border: '1px solid', borderColor: 'divider' }}>
            <img
              src={previewUrl}
              alt={t('richTextEditor.imageModal.previewAlt')}
              style={{ maxWidth: '100%', maxHeight: 200, display: 'block', margin: '0 auto' }}
            />
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose}>{t('common.cancel')}</Button>
        <Button variant="contained" onClick={handleInsert} disabled={!previewUrl.trim()}>
          {t('common.add')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
