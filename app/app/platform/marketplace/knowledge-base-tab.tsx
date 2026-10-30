'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Loader2, AlertTriangle, Plus, Pencil, Trash2, Search, BookOpen, Eye, EyeOff,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { EmptyState } from '@/components/ui/empty-state';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchSupportArticles, saveSupportArticle, deleteSupportArticle,
  SUPPORT_AUDIENCES, SUPPORT_KB_CATEGORIES,
  type SupportKnowledgeArticle, type SupportAudience, type SupportCategory,
} from '@/lib/support';
import { cn } from '@/lib/utils';

type Draft = {
  id: string | null;
  title: string;
  summary: string;
  body: string;
  category: SupportCategory;
  audience: SupportAudience;
  keywords: string;
  is_published: boolean;
  sort_order: string;
};

const EMPTY_DRAFT: Draft = {
  id: null,
  title: '',
  summary: '',
  body: '',
  category: 'OTHER',
  audience: 'ALL',
  keywords: '',
  is_published: true,
  sort_order: '100',
};

/**
 * The approved answers the assistant is given. Administrators maintain them here,
 * so an answer can be corrected without waiting for a code change. An article
 * switched off is never shown to the assistant, and only an article already
 * switched off can be deleted, so a live answer cannot disappear by accident.
 */
export default function MarketplaceKnowledgeBaseTab() {
  const { t } = usePreferences();

  const [articles, setArticles] = useState<SupportKnowledgeArticle[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | SupportCategory>('ALL');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setArticles(await fetchSupportArticles());
      setFailed(false);
    } catch {
      setFailed(true);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return articles.filter((a) => {
      if (categoryFilter !== 'ALL' && a.category !== categoryFilter) return false;
      if (!needle) return true;
      return (
        a.title.toLowerCase().includes(needle) ||
        a.body.toLowerCase().includes(needle) ||
        a.keywords.some((k) => k.toLowerCase().includes(needle))
      );
    });
  }, [articles, search, categoryFilter]);

  const startEdit = (article: SupportKnowledgeArticle) => {
    setError('');
    setDraft({
      id: article.id,
      title: article.title,
      summary: article.summary ?? '',
      body: article.body,
      category: article.category,
      audience: article.audience,
      keywords: article.keywords.join(', '),
      is_published: article.is_published,
      sort_order: String(article.sort_order),
    });
  };

  const save = async () => {
    if (!draft) return;
    setError('');
    if (!draft.title.trim()) {
      setError(t('mp.support.kb.titleRequired'));
      return;
    }
    if (!draft.body.trim()) {
      setError(t('mp.support.kb.bodyRequired'));
      return;
    }
    setSaving(true);
    try {
      await saveSupportArticle({
        id: draft.id,
        title: draft.title,
        summary: draft.summary,
        body: draft.body,
        category: draft.category,
        audience: draft.audience,
        keywords: draft.keywords,
        is_published: draft.is_published,
        sort_order: Number(draft.sort_order) || 100,
      });
      toast.success(t('mp.support.kb.saved'));
      setDraft(null);
      await load();
    } catch {
      setError(t('mp.support.kb.saveFailed'));
    }
    setSaving(false);
  };

  const togglePublished = async (article: SupportKnowledgeArticle) => {
    try {
      await saveSupportArticle({
        id: article.id,
        title: article.title,
        summary: article.summary ?? '',
        body: article.body,
        category: article.category,
        audience: article.audience,
        keywords: article.keywords.join(', '),
        is_published: !article.is_published,
        sort_order: article.sort_order,
      });
      toast.success(
        article.is_published ? t('mp.support.kb.switchedOff') : t('mp.support.kb.switchedOn')
      );
      await load();
    } catch {
      toast.error(t('mp.support.kb.saveFailed'));
    }
  };

  const remove = async (article: SupportKnowledgeArticle) => {
    try {
      await deleteSupportArticle(article.id);
      toast.success(t('mp.support.kb.deleted'));
      await load();
    } catch {
      toast.error(t('mp.support.kb.deleteNeedsOff'));
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (draft) {
    return (
      <div className="space-y-5">
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
            <div>
              <CardTitle className="text-base">
                {draft.id ? t('mp.support.kb.editTitle') : t('mp.support.kb.newTitle')}
              </CardTitle>
              <p className="mt-0.5 text-xs text-muted-foreground">{t('mp.support.kb.formHint')}</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setDraft(null)}>
              {t('common.cancel')}
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="kb-title">{t('mp.support.kb.fieldTitle')}</Label>
              <Input
                id="kb-title"
                value={draft.title}
                maxLength={140}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder={t('mp.support.kb.fieldTitlePlaceholder')}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="kb-summary">{t('mp.support.kb.fieldSummary')}</Label>
              <Input
                id="kb-summary"
                value={draft.summary}
                maxLength={200}
                onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="kb-body">{t('mp.support.kb.fieldBody')}</Label>
              <Textarea
                id="kb-body"
                rows={10}
                value={draft.body}
                onChange={(e) => setDraft({ ...draft, body: e.target.value })}
                placeholder={t('mp.support.kb.fieldBodyPlaceholder')}
              />
              <p className="text-xs text-muted-foreground">{t('mp.support.kb.fieldBodyHint')}</p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>{t('mp.support.kb.fieldCategory')}</Label>
                <Select
                  value={draft.category}
                  onValueChange={(v) => setDraft({ ...draft, category: v as SupportCategory })}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {SUPPORT_KB_CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>{t(`mp.support.cat.${c}`)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>{t('mp.support.kb.fieldAudience')}</Label>
                <Select
                  value={draft.audience}
                  onValueChange={(v) => setDraft({ ...draft, audience: v as SupportAudience })}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {SUPPORT_AUDIENCES.map((a) => (
                      <SelectItem key={a} value={a}>{t(`mp.support.kb.audience.${a}`)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">{t('mp.support.kb.fieldAudienceHint')}</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="kb-keywords">{t('mp.support.kb.fieldKeywords')}</Label>
                <Input
                  id="kb-keywords"
                  value={draft.keywords}
                  onChange={(e) => setDraft({ ...draft, keywords: e.target.value })}
                  placeholder={t('mp.support.kb.fieldKeywordsPlaceholder')}
                />
                <p className="text-xs text-muted-foreground">{t('mp.support.kb.fieldKeywordsHint')}</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="kb-order">{t('mp.support.kb.fieldOrder')}</Label>
                <Input
                  id="kb-order"
                  inputMode="numeric"
                  value={draft.sort_order}
                  onChange={(e) => setDraft({ ...draft, sort_order: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">{t('mp.support.kb.fieldOrderHint')}</p>
              </div>
            </div>

            <label className="flex items-start gap-3 rounded-tile border border-border p-3">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4"
                checked={draft.is_published}
                onChange={(e) => setDraft({ ...draft, is_published: e.target.checked })}
              />
              <span>
                <span className="block text-sm font-medium">{t('mp.support.kb.fieldPublished')}</span>
                <span className="block text-xs text-muted-foreground">
                  {t('mp.support.kb.fieldPublishedHint')}
                </span>
              </span>
            </label>

            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
                <p className="text-xs text-destructive">{error}</p>
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-border pt-4">
              <Button variant="ghost" onClick={() => setDraft(null)}>{t('common.cancel')}</Button>
              <Button onClick={save} disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t('mp.support.kb.save')}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="text-base">{t('mp.support.kb.title')}</CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">{t('mp.support.kb.subtitle')}</p>
          </div>
          <Button size="sm" onClick={() => { setError(''); setDraft({ ...EMPTY_DRAFT }); }}>
            <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            {t('mp.support.kb.new')}
          </Button>
        </CardHeader>
        <CardContent className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="flex items-center gap-1.5 text-xs">
              <Search className="h-3 w-3" aria-hidden />
              {t('mp.support.kb.search')}
            </Label>
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('mp.support.kb.searchPlaceholder')}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t('mp.support.kb.filterCategory')}</Label>
            <Select
              value={categoryFilter}
              onValueChange={(v) => setCategoryFilter(v as typeof categoryFilter)}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">{t('mp.support.kb.allCategories')}</SelectItem>
                {SUPPORT_KB_CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>{t(`mp.support.cat.${c}`)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {failed && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" aria-hidden />
            <p className="flex-1 text-sm text-destructive">{t('mp.support.kb.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
          </CardContent>
        </Card>
      )}

      {!failed && filtered.length === 0 && (
        <EmptyState
          icon={BookOpen}
          title={t('mp.support.kb.empty')}
          description={t('mp.support.kb.emptyHint')}
          bordered={false}
          className="py-14"
        />
      )}

      <div className="space-y-3">
        {filtered.map((article) => (
          <Card key={article.id} className={cn(!article.is_published && 'opacity-70')}>
            <CardContent className="space-y-2 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold">{article.title}</p>
                    <Badge variant="outline" className="text-xs">
                      {t(`mp.support.cat.${article.category}`)}
                    </Badge>
                    <Badge variant="outline" className="text-xs">
                      {t(`mp.support.kb.audience.${article.audience}`)}
                    </Badge>
                    <Badge
                      variant="outline"
                      className={cn(
                        'text-xs',
                        article.is_published
                          ? 'border-leaf-200 bg-leaf-50 text-leaf-700'
                          : 'border-border bg-muted text-muted-foreground'
                      )}
                    >
                      {article.is_published
                        ? t('mp.support.kb.published')
                        : t('mp.support.kb.unpublished')}
                    </Badge>
                  </div>
                  {article.summary && (
                    <p className="mt-1 text-xs text-muted-foreground">{article.summary}</p>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => togglePublished(article)}
                    aria-label={
                      article.is_published
                        ? t('mp.support.kb.switchOff')
                        : t('mp.support.kb.switchOn')
                    }
                  >
                    {article.is_published
                      ? <EyeOff className="h-4 w-4" aria-hidden />
                      : <Eye className="h-4 w-4" aria-hidden />}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => startEdit(article)}>
                    <Pencil className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    disabled={article.is_published}
                    onClick={() => remove(article)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
              </div>
              <p className="line-clamp-2 text-xs text-muted-foreground">{article.body}</p>
              {article.keywords.length > 0 && (
                <p className="text-xs text-muted-foreground/70">{article.keywords.join(' · ')}</p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
