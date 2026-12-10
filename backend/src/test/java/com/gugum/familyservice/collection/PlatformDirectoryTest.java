package com.gugum.familyservice.collection;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class PlatformDirectoryTest {
    @Test
    void onlyActiveHumanGroupMembersAreReturned() {
        HttpClient client = mock(HttpClient.class);
        @SuppressWarnings("unchecked") HttpResponse<byte[]> response = mock(HttpResponse.class);
        String uid = "a".repeat(64);
        String data = """
                {"pagination":{"total_pages":1},"results":[
                  {"uid":"%s","email":"yes@example.test","name":"Yes","type":"internal","is_active":true,"groups_obj":[{"name":"gugum-users"}]},
                  {"uid":"%s","email":"no@example.test","name":"No","type":"internal","is_active":false,"groups_obj":[{"name":"gugum-users"}]},
                  {"uid":"%s","email":"wrong@example.test","name":"No","type":"internal","is_active":true,"groups_obj":[{"name":"other"}]},
                  {"uid":"%s","email":"service@example.test","name":"No","type":"service_account","is_active":true,"groups_obj":[{"name":"gugum-users"}]}
                ]}
                """.formatted(uid, uid, uid, uid);
        when(response.statusCode()).thenReturn(200);
        when(response.body()).thenReturn(data.getBytes(StandardCharsets.UTF_8));
        when(client.sendAsync(any(HttpRequest.class), org.mockito.ArgumentMatchers.<HttpResponse.BodyHandler<byte[]>>any()))
                .thenReturn(CompletableFuture.completedFuture(response));
        var directory = new PlatformDirectory("https://directory.example.test", "secret", new ObjectMapper(), client);
        assertEquals(1, directory.eligibleUsers().size());
        assertEquals(uid, directory.eligibleUsers().getFirst().subject());
    }

    @Test
    void invalidConfigurationAndDirectoryFailureFailClosed() {
        HttpClient client = mock(HttpClient.class);
        assertThrows(ResponseStatusException.class,
                () -> new PlatformDirectory("http://directory.example.test", "secret", new ObjectMapper(), client).eligibleUsers());
        verifyNoInteractions(client);
        when(client.sendAsync(any(HttpRequest.class), org.mockito.ArgumentMatchers.<HttpResponse.BodyHandler<byte[]>>any()))
                .thenReturn(CompletableFuture.failedFuture(new IllegalStateException("not available")));
        assertThrows(ResponseStatusException.class,
                () -> new PlatformDirectory("https://directory.example.test", "secret", new ObjectMapper(), client).eligibleUsers());
    }

    @Test
    void invalidCaFailsClosedAtStartup() {
        assertThrows(IllegalStateException.class, () -> new PlatformDirectory(
                "https://directory.example.test", "secret", "invalid ca", new ObjectMapper()));
    }
}
