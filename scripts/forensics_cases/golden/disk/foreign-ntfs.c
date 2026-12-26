/* Fills an NTFS volume through libntfs-3g, the driver library of ntfs-3g, with a fixed clock. */
#include "config.h"
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include "types.h"
#include "attrib.h"
#include "dir.h"
#include "inode.h"
#include "layout.h"
#include "unistr.h"
#include "volume.h"

static long long now;                       /* set per run; the library asks for the time through clock_gettime */
int clock_gettime(clockid_t id, struct timespec *ts) { (void)id; now += 7; ts->tv_sec = now; ts->tv_nsec = 123456700; return 0; }

static ntfs_volume *vol;
static void die(const char *what) { fprintf(stderr, "%s: %s\n", what, strerror(errno)); exit(1); }
static ntfs_inode *at(const char *path) { ntfs_inode *ni = ntfs_pathname_to_inode(vol, NULL, path); if (!ni) die(path); return ni; }
static void split(const char *path, char *dir, const char **name) { const char *cut = strrchr(path, '/'); size_t n = cut - path; memcpy(dir, path, n); dir[n] = 0; if (!n) strcpy(dir, "/"); *name = cut + 1; }
static void put(ntfs_inode *ni, const char *stream, long long offset, const void *data, long long size) {
	ntfschar *uname = AT_UNNAMED; int length = 0;
	if (stream) { uname = NULL; length = ntfs_mbstoucs(stream, &uname); if (length < 0) die(stream); if (ntfs_attr_add(ni, AT_DATA, uname, length, NULL, 0)) die("stream"); }
	ntfs_attr *na = ntfs_attr_open(ni, AT_DATA, uname, length); if (!na) die("open data");
	if (ntfs_attr_pwrite(na, offset, size, data) != size) die("write");
	ntfs_attr_close(na); if (stream) free(uname);
}
static ntfs_inode *make(const char *path, mode_t type) {
	char dir[1024]; const char *name; split(path, dir, &name);
	ntfschar *uname = NULL; int length = ntfs_mbstoucs(name, &uname); ntfs_inode *parent = at(dir), *ni = ntfs_create(parent, 0, uname, length, type);
	if (!ni) die(path);
	free(uname); ntfs_inode_update_times(parent, NTFS_UPDATE_MCTIME); if (ntfs_inode_close(parent)) die("close parent"); return ni;
}
static void file(const char *path, const void *data, long long size) { ntfs_inode *ni = make(path, S_IFREG); if (size) put(ni, NULL, 0, data, size); if (ntfs_inode_close(ni)) die("close"); }
static void folder(const char *path) { if (ntfs_inode_close(make(path, S_IFDIR))) die("close"); }
static void erase(const char *path) {
	char dir[1024]; const char *name; split(path, dir, &name);
	ntfschar *uname = NULL; int length = ntfs_mbstoucs(name, &uname); ntfs_inode *parent = at(dir), *ni = at(path);
	if (ntfs_delete(vol, path, ni, parent, uname, length)) die(path);
	free(uname);
}
static const char *image;
static void again(void) { if (vol && ntfs_umount(vol, FALSE)) die("umount"); vol = ntfs_mount(image, 0); if (!vol) die("mount"); }
static char *text(const char *word, int size) { char *out = malloc(size + 1); int n = strlen(word); for (int i = 0; i < size; i++) out[i] = word[i % n]; out[size] = 0; return out; }

int main(int argc, char **argv) {
	now = atoll(argv[2]);
	image = argv[1]; again();
	char path[256]; ntfs_inode *ni, *dir;
	folder("/Projects"); folder("/Projects/2019"); folder("/Projects/Many");
	file("/Projects/readme.txt", "resident text\n", 14);
	file("/Projects/report final.docx", text("REPORT 2019 ", 21000), 21000);
	ni = at("/Projects/report final.docx"); put(ni, "Zone.Identifier", 0, "[ZoneTransfer]\r\nZoneId=3\r\n", 26); put(ni, "large stream", 0, text("stream ", 9000), 9000);
	dir = at("/Projects"); if (ntfs_set_ntfs_dos_name(ni, dir, "REPORT~1.DOC", 12, 0)) die("dos name");
	ni = at("/Projects/readme.txt"); dir = at("/Projects/2019"); { ntfschar *u = NULL; int n = ntfs_mbstoucs("linked.txt", &u); if (ntfs_link(ni, dir, u, n)) die("link"); free(u); } ntfs_inode_close(dir); ntfs_inode_close(ni);
	/* two files written in turns end up fragmented */
	file("/Projects/one.bin", text("1", 4096), 4096); file("/Projects/two.bin", text("2", 4096), 4096);
	for (int i = 1; i < 9; i++) { ni = at("/Projects/one.bin"); put(ni, NULL, i * 4096LL, text("1one", 4096), 4096); ntfs_inode_close(ni); ni = at("/Projects/two.bin"); put(ni, NULL, i * 4096LL, text("2two", 3000 + (i < 8) * 1096), 3000 + (i < 8) * 1096); ntfs_inode_close(ni); }
	/* a hole */
	file("/Projects/sparse.bin", text("head", 5000), 5000); ni = at("/Projects/sparse.bin"); put(ni, NULL, 200000, "tail", 4); ntfs_inode_close(ni);
	/* so many streams that the record overflows into an attribute list */
	file("/Projects/streams.txt", "main", 4); ni = at("/Projects/streams.txt"); for (int i = 0; i < 14; i++) { snprintf(path, sizeof path, "note %02d", i); put(ni, path, 0, text(path, 150 + i), 150 + i); } ntfs_inode_close(ni);
	for (int i = 0; i < 90; i++) { snprintf(path, sizeof path, "/Projects/Many/document number %03d.txt", i); file(path, text(path, 40 + i * 9), 40 + i * 9); }
	/* deletions: in the middle of an index, a whole folder, and files whose records are taken again */
	file("/Projects/budget old.xlsx", text("BUDGET ", 12000), 12000); erase("/Projects/budget old.xlsx");
	folder("/Projects/gone"); file("/Projects/gone/inside.txt", text("inside a deleted folder ", 6000), 6000); erase("/Projects/gone/inside.txt"); again(); erase("/Projects/gone"); again();
	for (int i = 85; i < 90; i++) { snprintf(path, sizeof path, "/Projects/Many/document number %03d.txt", i); erase(path); }
	for (int i = 44; i >= 20; i -= 4) { snprintf(path, sizeof path, "/Projects/Many/document number %03d.txt", i); erase(path); }
	if (argc > 3) { file("/Projects/later 1.txt", "later 1", 7); file("/Projects/later 2.txt", text("later 2 ", 5000), 5000); }
	if (ntfs_umount(vol, FALSE)) die("umount");
	return 0;
}
