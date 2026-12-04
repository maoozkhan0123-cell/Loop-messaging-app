'use client'

import { useState } from 'react'
import {
  Lightbulb,
  Plus,
  MessageSquare,
  Sparkles,
  X,
  Trash2,
  Search
} from 'lucide-react'
import { Avatar } from '@/components/ui/Avatar'
import { useIdeas, useIdeaComments } from '@/hooks/useIdeas'
import { useIsWorkspaceAdmin, useProfile } from '@/hooks/useProfile'
import { confirmDialog } from '@/components/ui/ConfirmDialog'
import type { Idea, IdeaComment, IdeaStatus } from '@/types/database'

const STATUS_CONFIG: Record<
  IdeaStatus,
  { label: string; bg: string; text: string; border: string }
> = {
  under_review: { label: 'Under Review', bg: '#F3E8FF', text: '#7E22CE', border: '#D8B4FE' },
  planned: { label: 'Planned', bg: '#E0F2FE', text: '#0369A1', border: '#7DD3FC' },
  in_progress: { label: 'In Progress', bg: '#FFEDD5', text: '#C2410C', border: '#FDBA74' },
  completed: { label: 'Completed', bg: '#DCFCE7', text: '#15803D', border: '#86EFAC' },
  archived: { label: 'Archived', bg: '#F3F4F6', text: '#4B5563', border: '#E5E7EB' }
}

export default function IdeasPage() {
  const { ideas, isLoading, isError, error, refetch, createIdea, updateStatus, deleteIdea, addComment } = useIdeas()
  const { data: currentProfile } = useProfile()
  const isAdmin = useIsWorkspaceAdmin()

  const [searchQuery, setSearchQuery] = useState('')
  const [showSubmitModal, setShowSubmitModal] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [submitError, setSubmitError] = useState('')
  const [actionError, setActionError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const [selectedIdea, setSelectedIdea] = useState<Idea | null>(null)

  const filteredIdeas = ideas.filter(
    (i) =>
      i.title.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
      i.description.toLowerCase().includes(searchQuery.trim().toLowerCase())
  )

  const handleSubmitIdea = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newTitle.trim() || !newDesc.trim()) return
    if (isSubmitting) return
    setIsSubmitting(true)
    setSubmitError('')
    try {
      await createIdea({ title: newTitle.trim(), description: newDesc.trim() })
      setNewTitle('')
      setNewDesc('')
      setShowSubmitModal(false)
    } catch (reason) { setSubmitError(messageOf(reason, 'The idea could not be saved. Try again.')) }
    finally { setIsSubmitting(false) }
  }
  const runAction = async (action: () => Promise<unknown>) => {
    setActionError('')
    try { await action() } catch (reason) { setActionError(messageOf(reason, 'The change could not be saved. Try again.')) }
  }

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full bg-[var(--surface-subtle)] overflow-hidden">
      {/* Page Header */}
      <header className="bg-[var(--surface)] border-b border-[var(--ui-border)] px-4 sm:px-6 py-3 sm:py-4 flex flex-wrap items-center justify-between gap-3 sm:gap-4 flex-shrink-0 shadow-2xs">
        <div className="flex items-center gap-2.5 sm:gap-3">
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-black flex items-center justify-center text-white shadow-sm flex-shrink-0">
            <Lightbulb size={18} />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-[var(--foreground)]">Team Ideas</h1>
            <p className="text-xs text-[var(--muted-foreground)] hidden sm:block">
              Share ideas and suggestions so everyone on the team can review and collaborate.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
          {/* Search bar */}
          <div className="relative flex-1 sm:flex-none">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]" />
            <input
              type="text"
              placeholder="Search team ideas..."
              aria-label="Search team ideas"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs bg-[var(--surface-muted)] border border-[var(--ui-border)] rounded-lg w-full sm:w-52 focus:outline-none focus:border-[#000000] focus:bg-[var(--surface)] transition-all"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowSubmitModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-black hover:bg-[#18181B] rounded-xl shadow-xs transition-all cursor-pointer"
          >
            <Plus size={15} /> Submit Idea
          </button>
        </div>
      </header>

      {/* Main Container */}
      <main className="min-h-0 flex-1 p-4 sm:p-6 overflow-y-auto w-full space-y-4">
        {actionError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{actionError}</p>}
        {isLoading ? (
          <div className="py-20 flex items-center justify-center text-[var(--muted-foreground)] text-sm gap-2">
            <div className="w-5 h-5 border-2 border-black border-t-transparent rounded-full animate-spin" />
            Loading team ideas...
          </div>
        ) : isError ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700"><h2 className="font-semibold">Ideas could not be loaded</h2><p className="mt-1">{messageOf(error, 'Check your connection and try again.')}</p><button type="button" onClick={() => void refetch()} className="mt-3 rounded-lg border border-current px-3 py-1.5 font-semibold">Retry ideas</button></div>
        ) : filteredIdeas.length === 0 ? (
          <div className="bg-[var(--surface)] rounded-2xl p-12 text-center border border-[var(--ui-border)] shadow-xs max-w-md">
            <div className="w-14 h-14 rounded-2xl bg-[var(--surface-muted)] flex items-center justify-center text-black mx-auto mb-3 border border-[var(--ui-border)]">
              <Sparkles size={28} />
            </div>
            <h3 className="text-base font-bold text-[var(--foreground)] mb-1">{searchQuery.trim() ? 'No matching ideas' : 'No Ideas Submitted Yet'}</h3>
            <p className="text-xs text-[var(--muted-foreground)] mb-5">
              {searchQuery.trim() ? 'Try another title or description.' : 'Submit the first idea to share your thoughts with the team!'}
            </p>
            <button
              type="button"
              onClick={() => searchQuery.trim() ? setSearchQuery('') : setShowSubmitModal(true)}
              className="px-4 py-2 text-xs font-semibold text-white bg-black hover:bg-[#18181B] rounded-xl shadow-xs"
            >
              {searchQuery.trim() ? 'Clear search' : 'Submit Idea'}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {filteredIdeas.map((idea) => {
              const statusCfg = STATUS_CONFIG[idea.status] || STATUS_CONFIG.under_review

              return (
                <div
                  key={idea.id}
                  className="bg-[var(--surface)] rounded-2xl border border-[var(--ui-border)] shadow-xs hover:shadow-md transition-all p-5 flex flex-col justify-between"
                >
                  {/* Card Top */}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      {/* Status Badge */}
                      <span
                        className="text-[10px] font-bold px-2.5 py-0.5 rounded-full border"
                        style={{
                          backgroundColor: statusCfg.bg,
                          color: statusCfg.text,
                          borderColor: statusCfg.border
                        }}
                      >
                        {statusCfg.label}
                      </span>

                      {/* Status Picker & Actions */}
                      <div className="flex items-center gap-2">
                        {/* Only the author or an admin may change status (enforced by the database too). */}
                        {(isAdmin || idea.author_id === currentProfile?.id) && <select
                          value={idea.status}
                          onChange={(e) =>
                            void runAction(() => updateStatus({ ideaId: idea.id, status: e.target.value as IdeaStatus }))
                          }
                          className="text-[10px] font-semibold bg-[var(--surface-subtle)] border border-[var(--ui-border)] rounded-lg px-2 py-0.5 text-[var(--secondary-foreground)] cursor-pointer focus:outline-none"
                        >
                          <option value="under_review">Status: Under Review</option>
                          <option value="planned">Status: Planned</option>
                          <option value="in_progress">Status: In Progress</option>
                          <option value="completed">Status: Completed</option>
                          <option value="archived">Status: Archived</option>
                        </select>}

                        {currentProfile && (idea.author_id === currentProfile.id || isAdmin) && (
                          <button
                            type="button"
                            onClick={() => {
                              void confirmDialog({ title: `Delete “${idea.title}”?`, description: 'The idea and its comments will be removed for everyone.' }).then((ok) => { if (ok) void runAction(() => deleteIdea(idea.id)) })
                            }}
                            className="text-[var(--muted-foreground)] hover:text-[#DC2626] p-1 rounded-lg"
                            title="Delete Idea"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Title */}
                    <h3
                      onClick={() => setSelectedIdea(idea)}
                      className="text-base font-bold text-[var(--foreground)] hover:text-[var(--secondary-foreground)] transition-colors cursor-pointer mb-2"
                    >
                      {idea.title}
                    </h3>

                    {/* Description */}
                    <p className="text-xs text-[var(--secondary-foreground)] leading-relaxed mb-4 whitespace-pre-wrap">
                      {idea.description}
                    </p>
                  </div>

                  {/* Card Footer */}
                  <div className="flex items-center justify-between text-[11px] text-[var(--muted-foreground)] pt-3 border-t border-[#F4F4F5]">
                    <div className="flex items-center gap-2">
                      {idea.author ? (
                        <div className="flex items-center gap-1.5">
                          <Avatar src={idea.author.avatar_url} name={idea.author.display_name} size={20} />
                          <span className="font-semibold text-[var(--foreground)]">{idea.author.display_name}</span>
                        </div>
                      ) : (
                        <span>Anonymous</span>
                      )}
                      <span>•</span>
                      <span>
                        {new Date(idea.created_at).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric'
                        })}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedIdea(idea)}
                      className="flex items-center gap-1.5 text-black font-semibold hover:bg-black hover:text-white cursor-pointer bg-[var(--surface-muted)] border border-[var(--ui-border)] px-3 py-1 rounded-lg transition-colors"
                    >
                      <MessageSquare size={13} />
                      {idea.comments_count || 0} Comments
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </main>

      {/* MODAL: Submit New Idea */}
      {showSubmitModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="submit-idea-heading" className="max-h-[calc(100dvh-2rem)] overflow-y-auto bg-[var(--surface)] rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-[var(--ui-border)]">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2 text-[#D97706]">
                <Lightbulb size={20} />
                <h3 id="submit-idea-heading" className="text-base font-bold text-[var(--foreground)]">Submit Team Idea</h3>
              </div>
              <button type="button" aria-label="Close idea form" disabled={isSubmitting} onClick={() => setShowSubmitModal(false)} className="text-[var(--muted-foreground)] hover:text-[var(--foreground)] disabled:opacity-50">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmitIdea} className="space-y-4">
              {submitError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{submitError}</p>}
              <div>
                <label className="block text-xs font-semibold text-[var(--secondary-foreground)] mb-1">Title *</label>
                <input
                  type="text"
                  required
                  placeholder="What is your idea or suggestion?"
                  aria-label="Idea title"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[var(--ui-border)] rounded-lg focus:outline-none focus:border-[#D97706]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--secondary-foreground)] mb-1">Description *</label>
                <textarea
                  required
                  rows={5}
                  placeholder="Explain the details of your idea so the team can think about it..."
                  aria-label="Idea description"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[var(--ui-border)] rounded-lg focus:outline-none focus:border-[#D97706] leading-relaxed"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setShowSubmitModal(false)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[var(--secondary-foreground)] hover:bg-[var(--surface-muted)] rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-[#D97706] hover:bg-[#B45309] rounded-lg shadow-xs"
                >
                  {isSubmitting ? 'Submitting…' : 'Submit Idea'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Idea Discussion */}
      {selectedIdea && (
        <IdeaDetailModal
          idea={ideas.find(idea => idea.id === selectedIdea.id) ?? selectedIdea}
          onClose={() => setSelectedIdea(null)}
          onAddComment={addComment}
        />
      )}
    </div>
  )
}

function IdeaDetailModal({
  idea,
  onClose,
  onAddComment
}: {
  idea: Idea
  onClose: () => void
  onAddComment: (params: { ideaId: string; content: string }) => Promise<IdeaComment>
}) {
  const [commentText, setCommentText] = useState('')
  const { data: comments = [], isLoading, isError, error, refetch } = useIdeaComments(idea.id)
  const [commentError, setCommentError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!commentText.trim()) return
    if (isSubmitting) return
    setIsSubmitting(true)
    setCommentError('')
    try { await onAddComment({ ideaId: idea.id, content: commentText.trim() }); setCommentText('') }
    catch (reason) { setCommentError(messageOf(reason, 'Your comment could not be saved. Try again.')) }
    finally { setIsSubmitting(false) }
  }

  const statusCfg = STATUS_CONFIG[idea.status] || STATUS_CONFIG.under_review

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center z-50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="idea-discussion-heading" className="bg-[var(--surface)] rounded-2xl max-w-2xl w-full p-6 shadow-2xl border border-[var(--ui-border)] max-h-[calc(100dvh-2rem)] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-[var(--ui-border)]">
          <span
            className="text-xs font-semibold px-2.5 py-0.5 rounded-full border"
            style={{
              backgroundColor: statusCfg.bg,
              color: statusCfg.text,
              borderColor: statusCfg.border
            }}
          >
            {statusCfg.label}
          </span>

          <button type="button" aria-label="Close idea discussion" disabled={isSubmitting} onClick={onClose} className="text-[var(--muted-foreground)] hover:text-[var(--foreground)]">
            <X size={18} />
          </button>
        </div>

        {/* Content Body */}
        <div className="min-h-0 flex-1 overflow-y-auto py-4 space-y-4">
          <h2 id="idea-discussion-heading" className="text-lg font-bold text-[var(--foreground)]">{idea.title}</h2>
          <p className="text-xs text-[var(--secondary-foreground)] leading-relaxed whitespace-pre-wrap">{idea.description}</p>

          <div className="flex items-center gap-2 text-xs text-[var(--muted-foreground)] pt-2 border-t border-[var(--ui-border)]">
            {idea.author && <Avatar src={idea.author.avatar_url} name={idea.author.display_name} size={20} />}
            <span>Submitted by {idea.author?.display_name || 'Anonymous'}</span>
            <span>•</span>
            <span>{new Date(idea.created_at).toLocaleDateString()}</span>
          </div>

          {/* Discussion */}
          <div className="pt-4 border-t border-[var(--ui-border)]">
            <h4 className="text-xs font-bold text-[var(--foreground)] mb-3 flex items-center gap-1.5">
              <MessageSquare size={14} className="text-[#D97706]" /> Discussion & Feedback ({comments.length})
            </h4>

            <div className="space-y-3 mb-4 max-h-48 overflow-y-auto pr-1">
              {isLoading ? (
                <p className="text-xs text-[var(--muted-foreground)]">Loading comments...</p>
              ) : isError ? (
                <div role="alert" className="text-xs text-red-700"><p>{messageOf(error, 'Comments could not be loaded.')}</p><button type="button" onClick={() => void refetch()} className="mt-2 underline">Retry comments</button></div>
              ) : comments.length === 0 ? (
                <p className="text-xs text-[var(--muted-foreground)] italic">No comments yet. Share your feedback!</p>
              ) : (
                comments.map((c) => (
                  <div key={c.id} className="flex items-start gap-2.5 bg-[var(--surface-subtle)] p-2.5 rounded-xl border border-[var(--ui-border)]">
                    <Avatar src={c.author?.avatar_url} name={c.author?.display_name || 'User'} size={24} />
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[var(--foreground)]">
                          {c.author?.display_name || 'User'}
                        </span>
                        <span className="text-[10px] text-[var(--muted-foreground)]">
                          {new Date(c.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--secondary-foreground)] mt-0.5 leading-relaxed">{c.content}</p>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Comment Form */}
            {commentError && <p role="alert" className="mb-2 rounded-lg bg-red-50 p-2 text-xs text-red-700">{commentError}</p>}
            <form onSubmit={handleCommentSubmit} className="flex gap-2">
              <input
                type="text"
                placeholder="Share your thoughts on this idea..."
                aria-label="Comment on idea"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                className="min-w-0 flex-1 px-3 py-1.5 text-xs border border-[var(--ui-border)] rounded-lg focus:outline-none focus:border-[#D97706]"
              />
              <button
                type="submit"
                disabled={isSubmitting || !commentText.trim()}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#D97706] hover:bg-[#B45309] rounded-lg"
              >
                {isSubmitting ? 'Posting…' : 'Comment'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  )
}

function messageOf(reason: unknown, fallback: string) {
  if (reason && typeof reason === 'object' && 'message' in reason && typeof reason.message === 'string') return reason.message
  return fallback
}
